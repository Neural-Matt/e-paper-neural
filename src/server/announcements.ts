import { z } from "zod";
import type { Database, Tx } from "./db";
import { notify } from "./notify";
import { can } from "./permissions";
import { Actor, AppError, requireCapability, withTenant } from "./tenancy";

export const announcementKinds = ["Announcement", "Policy update", "Management directive", "Emergency", "Recognition", "Operational instruction"] as const;
export const announceSchema = z.object({
  kind: z.enum(announcementKinds).default("Announcement"), title: z.string().trim().min(1, "Add a title.").max(200), body: z.string().trim().min(1, "Write the announcement.").max(20_000),
  unitId: z.string().max(100).nullable().default(null), mustAcknowledge: z.boolean().default(false), publishAt: z.iso.datetime().nullable().default(null), expiresAt: z.iso.datetime().nullable().default(null),
}).refine((a) => !a.expiresAt || a.expiresAt > (a.publishAt ?? new Date().toISOString()), "It must expire after it is published.");

/** Active members of the audience: everyone, or one unit and those below it. Outside consultants and partners are included only by unit. */
const audienceSql = `select m.id from membership m join role r on r.key = m.role_key where m.status = 'active' and
  case when a.unit_id is null then r.permissions->'resources'->'people'->>'read' = 'all'
  else m.org_unit_id in (with recursive tree as (select id from org_unit where id = a.unit_id union select o.id from org_unit o join tree t on o.parent_id = t.id) select id from tree) end`;

export function publishAnnouncement(db: Database, actor: Actor, input: z.infer<typeof announceSchema>) {
  requireCapability(actor, "announcements.publish");
  return withTenant(db, actor, async (tx) => {
    if (input.unitId && !(await tx.query("select 1 from org_unit where id = $1", [input.unitId])).length) throw new AppError(400, "Unknown department.");
    const [a] = await tx.query<{ id: string }>(
      "insert into announcement(tenant_id, kind, title, body, unit_id, must_acknowledge, publish_at, expires_at, author_id) values ($1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now()), $8, $9) returning id",
      [actor.tenantId, input.kind, input.title, input.body, input.unitId, input.mustAcknowledge, input.publishAt, input.expiresAt, actor.membershipId]);
    await announceDue(tx, actor.tenantId, new Date());
    return { id: a.id };
  });
}

/** Sends announcements whose time has come. Also runs in the background, so scheduled ones go out by themselves. */
export async function announceDue(tx: Tx, tenantId: string, now: Date) {
  const due = await tx.query<{ id: string; kind: string; title: string; must_acknowledge: boolean }>("select id, kind, title, must_acknowledge from announcement where not announced and withdrawn_at is null and publish_at <= $1 and (expires_at is null or expires_at > $1) for update skip locked", [now]);
  for (const a of due) {
    const audience = await tx.query<{ id: string }>(`select x.id from announcement a, lateral (${audienceSql}) x where a.id = $1`, [a.id]);
    for (const m of audience) {
      await notify(tx, tenantId, { to: m.id, kind: "announcement", category: "messages", title: `${a.kind}: ${a.title}`, link: `/messages?announcement=${a.id}`, key: `announce:${a.id}`, critical: a.kind === "Emergency", email: a.must_acknowledge || a.kind === "Emergency", meta: a.must_acknowledge ? { action: "Read it and confirm." } : {} });
    }
    await tx.query("update announcement set announced = true where id = $1", [a.id]);
  }
}

/** One reminder, a day later, to people who have not confirmed a mandatory announcement. */
export async function remindAcknowledgements(tx: Tx, tenantId: string, now: Date) {
  const waiting = await tx.query<{ id: string; title: string; member: string }>(
    `select a.id, a.title, x.id as member from announcement a, lateral (${audienceSql}) x where a.announced and a.must_acknowledge and a.withdrawn_at is null and (a.expires_at is null or a.expires_at > $1)
       and a.publish_at <= $1::timestamptz - interval '24 hours' and not exists (select 1 from announcement_receipt r where r.announcement_id = a.id and r.membership_id = x.id and r.acknowledged_at is not null)`, [now]);
  let sent = 0;
  for (const w of waiting) if (await notify(tx, tenantId, { to: w.member, kind: "announcement_reminder", category: "messages", title: `Please confirm: ${w.title}`, link: `/messages?announcement=${w.id}`, key: `announce-remind:${w.id}`, meta: { action: "Read it and confirm." } })) sent++;
  return sent;
}

export function listAnnouncements(db: Database, actor: Actor) {
  const publisher = can(actor.permissions, "announcements.publish");
  return withTenant(db, actor, (tx) => tx.query(
    `select a.id, a.kind, a.title, a.body, a.must_acknowledge as "mustAcknowledge", a.publish_at as "publishAt", a.expires_at as "expiresAt", a.withdrawn_at as "withdrawnAt", p.display_name as author, o.name as unit,
       r.read_at as "readAt", r.acknowledged_at as "acknowledgedAt", a.publish_at > now() as scheduled, $1 in (select id from (${audienceSql}) x) as "forMe",
       case when $2 then (select count(*)::int from (${audienceSql}) x) end as audience,
       case when $2 then (select count(*)::int from announcement_receipt q where q.announcement_id = a.id and q.acknowledged_at is not null and q.membership_id in (select id from (${audienceSql}) x)) end as acknowledged,
       case when $2 and a.must_acknowledge then (select json_agg(json_build_object('name', m.display_name, 'at', q.acknowledged_at) order by q.acknowledged_at) from announcement_receipt q join membership m on m.id = q.membership_id where q.announcement_id = a.id and q.acknowledged_at is not null) end as confirmed,
       case when $2 and a.must_acknowledge and a.announced then (select json_agg(m.display_name order by m.display_name) from membership m where m.id in (select id from (${audienceSql}) x)
         and not exists (select 1 from announcement_receipt q where q.announcement_id = a.id and q.membership_id = m.id and q.acknowledged_at is not null)) end as outstanding
     from announcement a join membership p on p.id = a.author_id left join org_unit o on o.id = a.unit_id left join announcement_receipt r on r.announcement_id = a.id and r.membership_id = $1
     where $2 or (a.announced and a.withdrawn_at is null and a.publish_at <= now() and (a.expires_at is null or a.expires_at > now()) and $1 in (select id from (${audienceSql}) x))
     order by a.publish_at desc limit 200`, [actor.membershipId, publisher]));
}

export const receiptSchema = z.object({ id: z.string().min(1).max(100), action: z.enum(["read", "acknowledge", "withdraw"]) });
export function markAnnouncement(db: Database, actor: Actor, { id, action }: z.infer<typeof receiptSchema>) {
  return withTenant(db, actor, async (tx) => {
    if (action === "withdraw") {
      requireCapability(actor, "announcements.publish");
      if (!(await tx.query("update announcement set withdrawn_at = now() where id = $1 and withdrawn_at is null returning id", [id])).length) throw new AppError(404, "Announcement not found.", "not_found");
      return {};
    }
    const [mine] = await tx.query(`select 1 from announcement a where a.id = $1 and a.announced and a.withdrawn_at is null and $2 in (select id from (${audienceSql}) x)`, [id, actor.membershipId]);
    if (!mine) throw new AppError(404, "Announcement not found.", "not_found");
    await tx.query(
      `insert into announcement_receipt(tenant_id, announcement_id, membership_id, read_at, acknowledged_at) values ($1, $2, $3, now(), case when $4 then now() end)
       on conflict (tenant_id, announcement_id, membership_id) do update set acknowledged_at = coalesce(announcement_receipt.acknowledged_at, excluded.acknowledged_at)`, [actor.tenantId, id, actor.membershipId, action === "acknowledge"]);
    return {};
  });
}
