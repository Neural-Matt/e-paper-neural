import "server-only";
import type { Database } from "./db";
import { emailProvider, sendEmail } from "./email";
import { withTenant } from "./tenancy";

interface DueRow { collection: string; id: string; title: string | null; due: string; owner_id: string; manager_id: string | null; owner_name: string }

const DAY = 86_400_000;
const LOCK_MINUTES = 5;

/** The calendar date in the organisation's own time zone. */
export function dateIn(timezone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
const utc = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** Monday to Friday days elapsed after `from`, up to and including `to`. Public holidays are not handled yet. */
export function businessDaysBetween(from: string, to: string): number {
  let count = 0;
  for (let t = utc(from) + DAY; t <= utc(to); t += DAY) if (![0, 6].includes(new Date(t).getUTCDay())) count++;
  return count;
}

/** The single reminder that applies today, or null. Each stage is sent once per item and deadline. */
export function stageFor(due: string, today: string): { stage: string; label: string; manager: boolean } | null {
  const left = Math.round((utc(due) - utc(today)) / DAY);
  if (left > 3) return null;
  if (left > 1) return { stage: "due_3", label: `Due in ${left} days`, manager: false };
  if (left === 1) return { stage: "due_1", label: "Due tomorrow", manager: false };
  if (left === 0) return { stage: "due_0", label: "Due today", manager: false };
  const late = businessDaysBetween(due, today);
  if (late < 1) return { stage: "overdue_0", label: "Overdue", manager: false };
  const step = late >= 5 ? 5 : late >= 3 ? 3 : 1;
  return { stage: `overdue_${step}`, label: "Overdue", manager: true };
}

/** Creates today's reminders for one organisation. Unique keys make repeated or overlapping runs harmless. */
async function scanTenant(db: Database, tenant: { id: string; timezone: string }, now: Date): Promise<number> {
  const today = dateIn(tenant.timezone, now);
  return withTenant(db, { tenantId: tenant.id }, async (tx) => {
    const rows = await tx.query<DueRow>(
      `select r.collection, r.id, r.data->>'title' as title, left(r.data->>'dueDate', 10) as due, r.owner_id, m.manager_id, m.display_name as owner_name
       from record r join membership m on m.tenant_id = r.tenant_id and m.id = r.owner_id and m.status = 'active'
       where r.deleted_at is null and r.collection in ('actions', 'tasks') and coalesce(r.data->>'status', 'Open') <> 'Completed'
         and r.data->>'dueDate' ~ '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])' and left(r.data->>'dueDate', 10) <= $1`,
      [new Date(utc(today) + 3 * DAY).toISOString().slice(0, 10)],
    );
    let created = 0;
    for (const row of rows) {
      const stage = stageFor(row.due, today);
      if (!stage) continue;
      const title = row.title || "Untitled item";
      const targets = [{ to: row.owner_id, title: `${stage.label}: ${title}`, body: `Deadline ${row.due}.` }];
      if (stage.manager && row.manager_id) targets.push({ to: row.manager_id, title: `${row.owner_name} is overdue: ${title}`, body: `Deadline ${row.due}. You are their manager.` });
      for (const target of targets) {
        const key = `${row.collection}:${row.id}:${row.due}:${stage.stage}`;
        const [note] = await tx.query<{ id: string }>(
          `insert into notification(tenant_id, membership_id, kind, title, body, link, dedupe_key)
           select $1, id, $3, $4, $5, $6, $7 from membership where id = $2 and status = 'active'
           on conflict (tenant_id, membership_id, dedupe_key) do nothing returning id`,
          [tenant.id, target.to, stage.stage, target.title, target.body, "/action-centre", key],
        );
        if (!note) continue;
        created++;
        await tx.query("insert into job(tenant_id, type, payload, dedupe_key) values ($1, 'email.notification', $2::jsonb, $3) on conflict do nothing", [tenant.id, JSON.stringify({ notificationId: note.id }), `email:${note.id}`]);
      }
    }
    return created;
  });
}

interface Job { id: string; tenant_id: string; payload: { notificationId?: string }; attempts: number; max_attempts: number }

/** Emails carry no record details unless the organisation has allowed it, because inboxes sit outside Titan's permissions. */
async function deliver(db: Database, job: Job) {
  const [mail] = await db.query<{ email: string; name: string; title: string; body: string; link: string; organisation: string; details: boolean }>(
    `select m.email, m.display_name as name, n.title, n.body, n.link, t.name as organisation, coalesce((t.settings->>'emailDetails')::boolean, false) as details
     from notification n join membership m on m.tenant_id = n.tenant_id and m.id = n.membership_id join tenant t on t.id = n.tenant_id
     where n.tenant_id = $1 and n.id = $2 and m.status = 'active'`,
    [job.tenant_id, job.payload.notificationId],
  );
  if (!mail) return;
  const url = `${(process.env.APP_URL ?? "").replace(/\/$/, "")}${mail.link}`;
  await sendEmail({
    to: mail.email,
    subject: mail.details ? mail.title : `${mail.organisation}: a commitment needs your attention`,
    text: `Hi ${mail.name},\n\n${mail.details ? `${mail.title}\n${mail.body}` : "You have a commitment that needs attention."}\n\nSign in to see it: ${url}`,
    idempotencyKey: job.id,
  });
}

async function runJobs(db: Database, deadline: number) {
  const result = { sent: 0, retrying: 0, failed: 0 };
  while (Date.now() < deadline) {
    // Also reclaims jobs whose worker died; skip locked lets several workers share the queue.
    const [job] = await db.query<Job>(
      `update job set status = 'running', attempts = attempts + 1, locked_until = now() + interval '${LOCK_MINUTES} minutes'
       where id = (select id from job where run_at <= now() and (status = 'queued' or (status = 'running' and locked_until < now()))
                   order by run_at for update skip locked limit 1)
       returning id, tenant_id, payload, attempts, max_attempts`,
    );
    if (!job) break;
    try {
      await deliver(db, job);
      await db.query("update job set status = 'done', finished_at = now(), locked_until = null, last_error = null where id = $1", [job.id]);
      result.sent++;
    } catch (error) {
      const final = job.attempts >= job.max_attempts;
      const message = (error instanceof Error ? error.message : "Unknown error").slice(0, 500);
      await db.query("update job set status = $2, last_error = $3, locked_until = null, run_at = now() + make_interval(mins => $4) where id = $1", [job.id, final ? "failed" : "queued", message, 2 ** job.attempts]);
      if (final) result.failed++;
      else result.retrying++;
    }
  }
  return result;
}

/** One pass of background work. Safe to run often, late, or on several machines at once. */
export async function tick(db: Database, now = new Date(), budgetMs = 40_000) {
  const deadline = Date.now() + budgetMs;
  const summary = { organisations: 0, notifications: 0, errors: 0, email: { sent: 0, retrying: 0, failed: 0 }, emailConfigured: emailProvider() !== null };
  for (const tenant of await db.query<{ id: string; timezone: string }>("select id, timezone from tenant")) {
    try {
      summary.notifications += await scanTenant(db, tenant, now);
      summary.organisations++;
    } catch (error) {
      // One organisation's bad data must not stop reminders for the others.
      summary.errors++;
      console.error("[titan] reminder scan failed", tenant.id, error);
    }
  }
  // Without a provider jobs stay queued, rather than burning their retries.
  if (summary.emailConfigured) summary.email = await runJobs(db, deadline);
  return summary;
}
