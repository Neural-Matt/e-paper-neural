import "server-only";
import { announceDue, remindAcknowledgements } from "./announcements";
import { createRecurring, State, submitted } from "./commitments";
import type { Database, Tx } from "./db";
import { emailProvider, sendEmail } from "./email";
import { Flag, flagNote } from "./flags";
import { lineOf, logEvent, Note, notify } from "./notify";
import { addDays, businessDaysBetween, DAY, dateIn, getPolicy, isDay, isWorkday, Policy, timeIn, utc } from "./policy";
import { withTenant } from "./tenancy";
import { runBriefs } from "./briefs";
import { runConnectors } from "./connect";
import { runContracts } from "./contracts";
import { runFlows } from "./flow";
import { runDocuments } from "./knowledge";
import { runMeetings } from "./meetings";
import { runStrategy } from "./strategy";
import { runKpis } from "./kpis";
import { runUpdates } from "./updates";

const LOCK_MINUTES = 5;
type Who = Policy["overdue"][number]["notify"][number];

interface Stage { stage: string; label: string; notify: Who[]; critical?: boolean }

/** Every stage reached today, latest first. Each is sent once per person, item and deadline. */
export function stagesFor(due: string, today: string, policy: Policy, options: { critical?: boolean; pastTime?: boolean } = {}): Stage[] {
  const left = Math.round((utc(due) - utc(today)) / DAY);
  if (left > 0) {
    const step = [...policy.remindDaysBefore].sort((a, b) => a - b).find((d) => left <= d);
    return step ? [{ stage: `due_${step}`, label: left === 1 ? "Due tomorrow" : `Due in ${left} days`, notify: ["owner"] }] : [];
  }
  const missed = left < 0 || options.pastTime;
  if (!missed) return [{ stage: "due_0", label: "Due today", notify: ["owner"] }];
  const late = businessDaysBetween(due, today, policy);
  const reached: Stage[] = policy.overdue.filter((s) => late >= s.days).sort((a, b) => b.days - a.days).map((s) => ({ stage: `overdue_${s.days}`, label: "Overdue", notify: s.notify }));
  if (options.critical) reached.push({ stage: "critical_missed", label: "Critical deadline missed", notify: ["owner", "manager", "executive"], critical: true });
  return reached.length ? reached : [{ stage: "overdue_0", label: "Overdue", notify: ["owner"] }];
}

interface Work {
  collection: string; id: string; title: string | null; due: string | null; due_time: string | null; priority: string | null; owner_id: string | null; owner_name: string | null; owner_active: boolean;
  ref: string | null; state: State | null; assigned_by: string | null; assigned_at: string | null; approver_id: string | null; escalate_to: string | null; submitted_at: string | null; escalated: boolean;
}
interface Load { overdue: number; today: number; week: number; awaiting: number; reviews: number }

/** Creates today's reminders and escalations for one organisation. Unique keys make repeated or overlapping runs harmless. */
async function scanTenant(db: Database, tenantId: string, now: Date): Promise<number> {
  return withTenant(db, { tenantId }, async (tx) => {
    const { policy, timezone } = await getPolicy(tx, tenantId);
    const today = dateIn(timezone, now), clock = timeIn(timezone, now);
    const awake = clock >= policy.sendFrom;
    let created = 0;
    const send = async (note: Note) => {
      const fresh = await notify(tx, tenantId, note);
      if (fresh) created++;
      return fresh;
    };
    await createRecurring(tx, tenantId, today);
    await announceDue(tx, tenantId, now);
    if (awake) created += await remindAcknowledgements(tx, tenantId, now);
    created += await runUpdates(tx, tenantId, now, awake);
    created += await runKpis(tx, tenantId, timezone, now, awake);
    created += await runFlows(tx, tenantId, now, awake);
    if (awake) created += (await runContracts(tx, tenantId, today)) + (await runMeetings(tx, tenantId, timezone, now)) + (await runStrategy(tx, tenantId, today)) + (await runDocuments(tx, tenantId, today));
    const rows = await tx.query<Work>(
      `select r.collection, r.id, r.data->>'title' as title, left(r.data->>'dueDate', 10) as due, r.data->>'dueTime' as due_time, r.data->>'priority' as priority, r.owner_id, m.display_name as owner_name, coalesce(m.status = 'active', false) as owner_active,
         c.ref, c.state, c.assigned_by, c.assigned_at, c.approver_id, c.escalate_to, c.submitted_at, false as escalated
       from record r left join membership m on m.id = r.owner_id left join commitment c on r.collection = 'actions' and c.record_id = r.id
       where r.deleted_at is null and r.collection in ('actions', 'tasks') and coalesce(r.data->>'status', 'Open') <> 'Completed' and coalesce(c.state, 'accepted') <> 'draft'`);
    const lines = new Map<string, Awaited<ReturnType<typeof lineOf>>>();
    const line = async (id: string) => {
      if (!lines.has(id)) lines.set(id, await lineOf(tx, id));
      return lines.get(id)!;
    };
    const loads = new Map<string, Load>();
    const loadOf = (id: string) => loads.get(id) ?? loads.set(id, { overdue: 0, today: 0, week: 0, awaiting: 0, reviews: 0 }).get(id)!;

    for (const row of rows) {
      const title = row.title || "Untitled item";
      const base = { category: "tasks" as const, link: row.collection === "actions" ? `/commitments?id=${encodeURIComponent(row.id)}` : "/action-centre" };
      const meta = { ref: row.ref ?? undefined, status: row.state ?? undefined, priority: row.priority ?? undefined, due: row.due ?? undefined };
      const waiting = row.state && submitted.includes(row.state) ? (row.state === "pending_approval" ? row.approver_id : row.assigned_by) : null;
      if (waiting) loadOf(waiting).reviews++;
      if (waiting && awake && row.submitted_at && now.getTime() - new Date(row.submitted_at).getTime() >= DAY) {
        await send({ ...base, to: waiting, category: "approvals", kind: "review_waiting", title: `Still waiting for your review: ${title}`, key: `review:${row.id}:${new Date(row.submitted_at).toISOString()}`, meta: { ...meta, action: "Verify the work or send it back." } });
      }
      if (row.state === "awaiting_acknowledgement" && row.owner_id && row.owner_active) {
        loadOf(row.owner_id).awaiting++;
        if (awake && now.getTime() - new Date(row.assigned_at!).getTime() >= policy.ackHours * 3_600_000) {
          await send({ ...base, to: row.owner_id, kind: "ack_reminder", title: `Please confirm: ${title}`, body: "You have not yet confirmed you received this.", key: `ack:${row.id}:${new Date(row.assigned_at!).toISOString()}`, meta: { ...meta, action: "Accept the commitment, or say why you cannot." } });
        }
      }
      if (!isDay(row.due)) continue;
      const pastTime = Boolean(row.due === today && row.due_time && row.due_time <= clock);
      const late = row.due < today || pastTime;
      if (row.owner_id) {
        const mine = loadOf(row.owner_id);
        if (late) mine.overdue++;
        else if (row.due === today) mine.today++;
        else if (row.due <= addDays(today, 7)) mine.week++;
      }
      // Work already handed in is waiting on its reviewer, who is reminded above.
      if (waiting) continue;
      const critical = row.priority === "Critical";
      const reachedBy = new Set<string>();
      for (const s of stagesFor(row.due, today, policy, { critical, pastTime })) {
        const urgent = s.critical === true;
        if (!awake && !urgent) continue;
        const targets: Array<{ who: Who; id: string | null }> = [];
        for (const who of s.notify) {
          const id = who === "owner" ? (row.owner_active ? row.owner_id : null)
            : who === "manager" ? (row.owner_id ? (await line(row.owner_id)).manager : null) ?? (row.assigned_by !== row.owner_id ? row.assigned_by : null)
            : who === "department_head" ? (row.owner_id ? (await line(row.owner_id)).head : null)
            : policy.executiveId;
          targets.push({ who, id });
        }
        if (urgent || s.notify.includes("executive")) targets.push({ who: "executive", id: row.escalate_to });
        for (const { who, id } of targets) {
          // One message per person per pass, for the most serious stage.
          if (!id || reachedBy.has(id) || (who !== "owner" && id === row.owner_id)) continue;
          reachedBy.add(id);
          const own = who === "owner";
          const fresh = await send({
            ...base, to: id, kind: s.stage, critical: urgent || (critical && late), title: own ? `${s.label}: ${title}` : `${row.owner_name ?? "Nobody"} is overdue: ${title}`,
            body: `Deadline ${row.due}${row.due_time ? ` ${row.due_time}` : ""}.${own ? "" : " This has been escalated to you."}`, key: `${row.collection}:${row.id}:${row.due}:${s.stage}`,
            // Early reminders reach people in the app and the digest; only the last day and later go by email.
            email: !s.stage.startsWith("due_") || ["due_0", "due_1"].includes(s.stage), meta: { ...meta, action: own ? "Finish it, or explain what is in the way." : "Help get this moving." },
          });
          if (fresh && !own) await logEvent(tx, tenantId, null, row.collection, row.id, "escalated", { stage: s.stage, to: id });
        }
      }
    }
    const flags = await scanFlags(tx, tenantId, now, awake, send);
    if (policy.digest && clock >= policy.digestTime && isWorkday(today, policy)) await sendDigests(tx, today, policy, loads, flags, send);
    return created;
  });
}

type Send = (note: Note) => Promise<boolean>;

async function scanFlags(tx: Tx, tenantId: string, now: Date, awake: boolean, send: Send) {
  const open = await tx.query<Flag>("select * from flag where status not in ('closed', 'accepted')");
  for (const f of open) {
    const p1 = f.severity === "P1";
    if (f.status === "resolved" || (!awake && !p1)) continue;
    const at = now.getTime(), end = new Date(f.resolve_due).getTime(), start = new Date(f.created_at).getTime();
    const breach = at > end ? "resolve" : f.status === "raised" && at > new Date(f.ack_due).getTime() ? "ack" : null;
    if (!breach && f.owner_id && at > start + (end - start) * 0.75) await send({ to: f.owner_id, ...flagNote(f, "flag_near", "Resolution due soon", "Resolve it, or say what is needed.", `near:${end}`) });
    if (!breach) continue;
    const late = breach === "ack" ? "Not acknowledged in time" : "Not resolved in time";
    const stamp = `${breach}:${breach === "ack" ? new Date(f.ack_due).getTime() : end}:${f.owner_id}`;
    if (f.owner_id) await send({ to: f.owner_id, ...flagNote(f, `flag_${breach}_breach`, late, breach === "ack" ? "Acknowledge it now." : "Resolve it, or say what is in the way.", stamp) });
    if (f.escalate_to && !f.implicated.includes(f.escalate_to) && (await send({ to: f.escalate_to, ...flagNote(f, `flag_${breach}_breach`, late, "Step in, or reassign it.", stamp) }))) {
      await logEvent(tx, tenantId, null, "flag", f.id, "escalated", { stage: breach, to: f.escalate_to });
    }
  }
  return open;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One message a day per person instead of many. Contains counts only, so it is safe to email. */
async function sendDigests(tx: Tx, today: string, policy: Policy, loads: Map<string, Load>, flags: Flag[], send: Send) {
  const members = await tx.query<{ id: string; name: string; manager_id: string | null; everything: boolean; off: boolean }>(
    `select m.id, m.display_name as name, m.manager_id, (r.permissions->'resources'->'work'->>'read' = 'all' and r.permissions->'capabilities' ? 'decisions.decide') as everything,
       coalesce((select value->>'digest' = 'off' from member_state s where s.membership_id = m.id and s.key = 'notify'), false) as off
     from membership m join role r on r.key = m.role_key where m.status = 'active'`);
  const total = [...loads.values()].reduce((n, l) => n + l.overdue, 0);
  for (const m of members) {
    if (m.off) continue;
    const l = loads.get(m.id);
    const lines: string[] = [];
    if (l?.overdue) lines.push(`${plural(l.overdue, "commitment is", "commitments are")} overdue.`);
    if (l?.today) lines.push(`${plural(l.today, "commitment is", "commitments are")} due today.`);
    if (l?.week) lines.push(`${plural(l.week, "commitment is", "commitments are")} due in the next week.`);
    if (l?.awaiting) lines.push(`${plural(l.awaiting, "commitment needs", "commitments need")} your confirmation.`);
    if (l?.reviews) lines.push(`${plural(l.reviews, "item is", "items are")} waiting for your review.`);
    const issues = flags.filter((f) => f.owner_id === m.id && f.status !== "resolved").length;
    if (issues) lines.push(`${plural(issues, "open issue is", "open issues are")} yours to resolve.`);
    const team = members.filter((t) => t.manager_id === m.id).map((t) => ({ name: t.name, n: loads.get(t.id)?.overdue ?? 0 })).filter((t) => t.n);
    if (team.length) lines.push(`Your team has overdue work: ${team.map((t) => `${t.name} ${t.n}`).join(", ")}.`);
    if (m.everything || m.id === policy.executiveId) {
      if (total) lines.push(`Across the organisation, ${plural(total, "commitment is", "commitments are")} overdue.`);
      // Confidential reports are deliberately left out of every summary.
      const serious = flags.filter((f) => !f.confidential && ["P1", "P2"].includes(f.severity) && f.status !== "resolved").length;
      if (serious) lines.push(`${plural(serious, "critical or high issue is", "critical or high issues are")} open.`);
    }
    if (lines.length) await send({ to: m.id, kind: "digest", category: "system", title: "Your day in Titan", body: lines.join("\n"), link: "/workspace", key: `digest:${today}`, meta: { action: "Open your workspace." } });
  }
}

interface Job { id: string; tenant_id: string; payload: { notificationId?: string }; attempts: number; max_attempts: number }
const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const words = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

/** Emails carry no record details unless the organisation has allowed it, because inboxes sit outside Titan's permissions. */
async function deliver(db: Database, job: Job) {
  const [mail] = await db.query<{ email: string; name: string; title: string; body: string; link: string; kind: string; private: boolean; meta: NonNullable<Note["meta"]>; organisation: string; details: boolean }>(
    `select m.email, m.display_name as name, n.title, n.body, n.link, n.kind, n.private, n.meta, t.name as organisation, coalesce((t.settings->>'emailDetails')::boolean, false) as details
     from notification n join membership m on m.tenant_id = n.tenant_id and m.id = n.membership_id join tenant t on t.id = n.tenant_id
     where n.tenant_id = $1 and n.id = $2 and m.status = 'active'`,
    [job.tenant_id, job.payload.notificationId],
  );
  if (!mail) return;
  const url = `${(process.env.APP_URL ?? "").replace(/\/$/, "")}${mail.link}`;
  const open = (mail.details || mail.kind === "digest") && !mail.private;
  const lead = open ? [mail.title, ...mail.body.split("\n")].filter(Boolean) : ["Something in Titan needs your attention."];
  const facts = Object.entries({ Reference: mail.meta.ref, Status: mail.meta.status && words(mail.meta.status), Priority: mail.meta.priority, Due: mail.meta.due, "What to do": mail.meta.action }).filter((f): f is [string, string] => Boolean(f[1]));
  await sendEmail({
    to: mail.email,
    subject: (open ? mail.title : `${mail.organisation}: ${mail.meta.ref ? `${mail.meta.ref} needs` : "something needs"} your attention`).replace(/[\r\n]+/g, " "),
    text: `Hi ${mail.name},\n\n${lead.join("\n")}\n\n${facts.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nSign in to see it: ${url}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#0f172a"><p style="font-size:13px;color:#64748b">${escapeHtml(mail.organisation)} · Titan Brief</p><p>Hi ${escapeHtml(mail.name)},</p>${lead.map((l, i) => `<p style="${i ? "" : "font-weight:600"}">${escapeHtml(l)}</p>`).join("")}<table style="font-size:14px">${facts.map(([k, v]) => `<tr><td style="padding:3px 16px 3px 0;color:#64748b">${k}</td><td>${escapeHtml(v)}</td></tr>`).join("")}</table><p style="margin-top:20px"><a href="${escapeHtml(url)}" style="background:#0f172a;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Open in Titan</a></p></div>`,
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
  for (const tenant of await db.query<{ id: string }>("select id from tenant")) {
    try {
      // Fresh data first, then reminders, then briefs that describe both.
      await runConnectors(db, tenant.id, now, deadline - budgetMs / 2);
      summary.notifications += await scanTenant(db, tenant.id, now);
      summary.notifications += await runBriefs(db, tenant.id, now, deadline - budgetMs / 4);
      summary.organisations++;
    } catch (error) {
      // One organisation's bad data must not stop reminders for the others.
      summary.errors++;
      console.error("[titan] reminder scan failed", tenant.id, error);
    }
  }
  // Without a provider jobs stay queued, rather than burning their retries.
  if (summary.emailConfigured) summary.email = await runJobs(db, deadline);
  // The health check reads this, so a scheduler that stops is noticed.
  await db.query("insert into heartbeat(name, at, detail) values ('tick', $1, $2::jsonb) on conflict (name) do update set at = excluded.at, detail = excluded.detail", [now, JSON.stringify(summary)]);
  return summary;
}
