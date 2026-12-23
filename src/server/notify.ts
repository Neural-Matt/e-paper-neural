import type { Tx } from "./db";

export type Category = "tasks" | "decisions" | "approvals" | "mentions" | "messages" | "flags" | "updates" | "system";
export interface Note {
  to: string;
  kind: string;
  category: Category;
  title: string;
  body?: string;
  link: string;
  /** One notification per member and key, however often the work runs. */
  key: string;
  critical?: boolean;
  private?: boolean;
  /** Routine notes skip email and reach people through the daily digest. */
  email?: boolean;
  /** Facts for the email that reveal nothing about the content. */
  meta?: { ref?: string; status?: string; priority?: string; due?: string; action?: string };
}

/** Records a notification once and queues its email. Returns false when it already existed. */
export async function notify(tx: Tx, tenantId: string, note: Note): Promise<boolean> {
  const [row] = await tx.query<{ id: string; email: string | null }>(
    `insert into notification(tenant_id, membership_id, kind, category, title, body, link, dedupe_key, critical, private, meta)
     select $1, id, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb from membership where id = $2 and status = 'active'
     on conflict (tenant_id, membership_id, dedupe_key) do nothing
     returning id, (select value->>'email' from member_state s where s.tenant_id = $1 and s.membership_id = $2 and s.key = 'notify') as email`,
    [tenantId, note.to, note.kind, note.category, note.title.slice(0, 300), note.body ?? "", note.link, note.key, note.critical ?? false, note.private ?? false, JSON.stringify(note.meta ?? {})],
  );
  if (!row) return false;
  // People can turn routine email off, but not critical alerts.
  if (note.email !== false && (note.critical || row.email !== "off")) {
    await tx.query("insert into job(tenant_id, type, payload, dedupe_key) values ($1, 'email.notification', $2::jsonb, $3) on conflict do nothing", [tenantId, JSON.stringify({ notificationId: row.id }), `email:${row.id}`]);
  }
  return true;
}

export async function nextRef(tx: Tx, tenantId: string, kind: "TB" | "ISS" | "APR" | "MTG") {
  const [row] = await tx.query<{ value: number }>("insert into counter(tenant_id, kind, value) values ($1, $2, 1) on conflict (tenant_id, kind) do update set value = counter.value + 1 returning value", [tenantId, kind]);
  return `${kind}-${String(row.value).padStart(4, "0")}`;
}

export async function logEvent(tx: Tx, tenantId: string, actorId: string | null, collection: string, id: string, kind: string, detail: Record<string, unknown> = {}) {
  await tx.query("insert into record_event(tenant_id, collection, record_id, kind, actor_id, detail) values ($1, $2, $3, $4, $5, $6::jsonb)", [tenantId, collection, id, kind, actorId, JSON.stringify(detail)]);
}

/** Managers and department heads responsible for a member. A person is never their own escalation. */
export async function lineOf(tx: Tx, memberId: string) {
  const [member] = await tx.query<{ manager_id: string | null; org_unit_id: string | null }>("select m.manager_id, m.org_unit_id from membership m where m.id = $1", [memberId]);
  const heads = member?.org_unit_id
    ? await tx.query<{ head: string | null }>(
        `with recursive up as (select id, parent_id, head_id, 0 as depth from org_unit where id = $1
           union all select o.id, o.parent_id, o.head_id, up.depth + 1 from org_unit o join up on o.id = up.parent_id where up.depth < 30)
         select coalesce((select id from membership where id = up.head_id and status = 'active'),
           (select id from membership m where m.org_unit_id = up.id and m.role_key = 'head_of_department' and m.status = 'active' order by created_at limit 1)) as head
         from up order by depth`, [member.org_unit_id])
    : [];
  const [manager] = member?.manager_id ? await tx.query<{ id: string }>("select id from membership where id = $1 and status = 'active'", [member.manager_id]) : [];
  return { manager: manager?.id ?? null, head: heads.map((h) => h.head).find((h) => h && h !== memberId) ?? null };
}
