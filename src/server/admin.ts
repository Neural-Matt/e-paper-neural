import "server-only";
import { z } from "zod";
import type { Database, Tx } from "./db";
import { assertAssignable, assertGrantable, reportAssignment } from "./onboarding";
import { can, Capability, collections, PermissionSet, scopeFor } from "./permissions";
import { notify } from "./notify";
import { getPolicy, Policy } from "./policy";
import { Actor, AppError, requireCapability, withTenant } from "./tenancy";

const scope = z.enum(["none", "own", "department", "all"]);
const access = z.object({ read: scope, write: scope });
const rank = { none: 0, own: 1, department: 2, all: 3 };
export const permissionSchema = z.object({
  resources: z
    .object({ people: access, work: access, decisions: access, projects: access, commercial: access, finance: access, performance: access, sources: access, issues: access })
    .refine((r) => Object.values(r).every((a) => rank[a.write] <= rank[a.read]), "People cannot change records they are not able to see."),
  capabilities: z.array(z.enum(["members.manage", "members.assign", "roles.manage", "tenant.manage", "audit.read", "decisions.decide", "data.export", "data.import", "ai.use", "issues.confidential", "announcements.publish", "updates.manage", "workflows.manage", "requests.view_all"])).transform((c) => [...new Set(c)]),
}) satisfies z.ZodType<PermissionSet>;
export const unitTypes = ["subsidiary", "country", "region", "branch", "business_unit", "department", "team", "cost_centre"] as const;

const adminCapabilities: Capability[] = ["members.manage", "roles.manage", "tenant.manage"];

/** Serialises administrative changes, so two people acting at once cannot get past the checks below. */
async function lock(tx: Tx, actor: Actor) {
  await tx.query("select pg_advisory_xact_lock(hashtext($1))", [`admin:${actor.tenantId}`]);
  const [still] = await tx.query("select 1 from membership m join role r on r.key = m.role_key where m.id = $1 and m.status = 'active' and m.role_key = $2", [actor.membershipId, actor.roleKey]);
  if (!still) throw new AppError(403, "Your own access has changed. Reload and try again.", "forbidden");
}

async function assertAdministratorRemains(tx: Tx) {
  const [row] = await tx.query("select 1 from membership m join role r on r.key = m.role_key where m.status = 'active' and m.user_id is not null and r.permissions->'capabilities' @> $1::jsonb limit 1", [JSON.stringify(adminCapabilities)]);
  if (!row) throw new AppError(409, "At least one active person must keep full administration rights.", "last_admin");
}

export function getAdmin(db: Database, actor: Actor) {
  if (!adminCapabilities.some((c) => can(actor.permissions, c))) throw new AppError(403, "You do not have permission to do this.", "forbidden");
  // Names and email addresses go only to people who manage members; the other tabs need counts.
  const people = can(actor.permissions, "members.manage");
  return withTenant(db, actor, async (tx) => ({
    tenant: (await tx.query("select id, name, currency, timezone, require_mfa as \"requireMfa\", coalesce((settings->>'emailDetails')::boolean, false) as \"emailDetails\" from tenant"))[0],
    members: !people ? [] : await tx.query(`select id, display_name as name, email, job_title as "jobTitle", role_key as role, org_unit_id as "orgUnitId", manager_id as "managerId", status from membership where status <> 'removed' order by display_name`),
    // Only people who manage departments can act on these.
    unmatched: can(actor.permissions, "tenant.manage") ? await unmatched(tx) : [],
    aliases: can(actor.permissions, "tenant.manage") ? await tx.query('select id, alias, org_unit_id as "unitId" from department_alias order by alias') : [],
    units: await tx.query(`select o.id, o.name, o.type, o.parent_id as "parentId", o.head_id as "headId", (select count(*)::int from membership m where m.org_unit_id = o.id and m.status <> 'removed') as members from org_unit o order by o.name`),
    roles: await tx.query(`select r.key, r.name, r.permissions, r.is_system as "isSystem",
      (exists (select 1 from membership m where m.role_key = r.key) or exists (select 1 from invitation i where i.role_key = r.key)) as "inUse", (select count(*)::int from membership m where m.role_key = r.key and m.status <> 'removed') as members from role r order by r.is_system desc, r.name`),
    invitations: !people ? [] : await tx.query(`select id, email, display_name as name, role_key as role, org_unit_id as "orgUnitId", expires_at as "expiresAt" from invitation where accepted_at is null and expires_at > now() order by created_at desc`),
  }));
}

export interface MemberChange { id: string; role?: string; orgUnitId?: string | null; managerId?: string | null; jobTitle?: string; status?: "active" | "suspended" | "removed" }

export function updateMember(db: Database, actor: Actor, change: MemberChange) {
  requireCapability(actor, "members.manage");
  return withTenant(db, actor, async (tx) => {
    await lock(tx, actor);
    const [member] = await tx.query<{ name: string; role_key: string; org_unit_id: string | null; manager_id: string | null; job_title: string; status: string; permissions: PermissionSet }>(
      "select m.display_name as name, m.role_key, m.org_unit_id, m.manager_id, m.job_title, m.status, r.permissions from membership m join role r on r.key = m.role_key where m.id = $1 and m.status <> 'removed'", [change.id]);
    if (!member) throw new AppError(404, "Member not found.", "not_found");
    const next = {
      role: change.role ?? member.role_key, status: change.status ?? member.status, jobTitle: change.jobTitle ?? member.job_title,
      unit: change.orgUnitId === undefined ? member.org_unit_id : change.orgUnitId, manager: change.managerId === undefined ? member.manager_id : change.managerId,
    };
    // Someone's unit decides which department records they see, so it counts as access too.
    if (change.id === actor.membershipId && (next.role !== member.role_key || next.status !== member.status || next.unit !== member.org_unit_id)) {
      throw new AppError(403, "You cannot change your own access. Ask another administrator.", "forbidden");
    }
    await assertAssignable(tx, actor, member.permissions);
    let access = member.permissions, roleName = "";
    if (next.role !== member.role_key) {
      const [role] = await tx.query<{ name: string; permissions: PermissionSet }>("select name, permissions from role where key = $1", [next.role]);
      if (!role) throw new AppError(400, "Unknown role.");
      access = role.permissions; roleName = role.name;
    }
    if (next.role !== member.role_key || next.unit !== member.org_unit_id) {
      await assertAssignable(tx, actor, access, next.unit);
      await reportAssignment(tx, actor, roleName ? `made ${member.name} ${roleName}` : `moved ${member.name} to another department`, `member:${change.id}:${crypto.randomUUID()}`);
    }
    if (next.unit && !(await tx.query("select 1 from org_unit where id = $1", [next.unit])).length) throw new AppError(400, "Unknown department.");
    if (next.manager && next.manager !== member.manager_id) {
      if (!(await tx.query("select 1 from membership where id = $1 and status = 'active'", [next.manager])).length) throw new AppError(400, "Choose an active member as manager.");
      const [loop] = await tx.query(
        `with recursive up as (select id, manager_id from membership where id = $1 union select m.id, m.manager_id from membership m join up on m.id = up.manager_id)
         select 1 from up where id = $2`, [next.manager, change.id]);
      if (loop) throw new AppError(400, "That would make someone their own manager.");
    }
    await tx.query("update membership set role_key = $2, org_unit_id = $3, manager_id = $4, job_title = $5, status = $6 where id = $1", [change.id, next.role, next.unit, next.manager, next.jobTitle, next.status]);
    // Escalations go to managers, so nobody may be left reporting to a person who has gone.
    if (next.status === "removed") await tx.query("update membership set manager_id = $2 where manager_id = $1", [change.id, next.manager]);
    await assertAdministratorRemains(tx);
    return {};
  });
}

/** For someone who has lost their phone and backup codes. They still need their password, and set it up again at the next sign-in. */
export async function resetTwoStep(db: Database, actor: Actor, memberId: string) {
  requireCapability(actor, "members.manage");
  if (memberId === actor.membershipId) throw new AppError(403, "Ask another administrator to reset yours.", "forbidden");
  const target = await withTenant(db, actor, async (tx) => {
    await lock(tx, actor);
    const [m] = await tx.query<{ name: string; user_id: string | null; permissions: PermissionSet }>("select m.display_name as name, m.user_id, r.permissions from membership m join role r on r.key = m.role_key where m.id = $1 and m.status = 'active'", [memberId]);
    if (!m?.user_id) throw new AppError(404, "Member not found.", "not_found");
    await assertAssignable(tx, actor, m.permissions);
    return m;
  });
  await db.transaction(async (tx) => {
    // Sign-in details belong to the person, not to one organisation, so nobody can reset them for a member of another one.
    if ((await tx.query("select 1 from membership where user_id = $1 and tenant_id <> $2 and status <> 'removed'", [target.user_id, actor.tenantId])).length) throw new AppError(409, "This person also belongs to another organisation, so it cannot be reset here.", "shared_account");
    await tx.query("delete from auth_two_factor where user_id = $1", [target.user_id]);
    await tx.query("update auth_user set two_factor_enabled = false where id = $1", [target.user_id]);
    await tx.query("delete from auth_session where user_id = $1", [target.user_id]);
    await tx.query(`insert into audit_log(tenant_id, actor_id, action, entity, entity_id, before, after) values ($1, $2, 'update', 'membership', $3, jsonb_build_object('display_name', $4::text, 'two_step_verification', 'on'), jsonb_build_object('display_name', $4::text, 'two_step_verification', 'reset'))`, [actor.tenantId, actor.membershipId, memberId, target.name]);
  });
  await withTenant(db, actor, async (tx) => {
    const key = `mfa:${crypto.randomUUID()}`;
    await reportAssignment(tx, actor, `reset two-step verification for ${target.name}`, key);
    await notify(tx, actor.tenantId, { to: memberId, kind: "two_step_reset", category: "system", critical: true, title: `${actor.name} reset your two-step verification`, body: "If you did not ask for this, tell your administrator now.", link: "/settings", key });
  });
  return {};
}

export function revokeInvitation(db: Database, actor: Actor, id: string) {
  requireCapability(actor, "members.manage");
  return withTenant(db, actor, async (tx) => {
    const rows = await tx.query("update invitation set expires_at = now() where id = $1 and accepted_at is null and expires_at > now() returning id", [id]);
    if (!rows.length) throw new AppError(404, "Invitation not found.", "not_found");
    return {};
  });
}

export interface UnitInput { id?: string; headId?: string | null; name: string; type: (typeof unitTypes)[number]; parentId: string }

export function saveUnit(db: Database, actor: Actor, input: UnitInput) {
  requireCapability(actor, "tenant.manage");
  return withTenant(db, actor, (tx) => saveUnitIn(tx, actor, input));
}
export async function saveUnitIn(tx: Tx, actor: Actor, input: UnitInput) {
  await lock(tx, actor);
  if (!(await tx.query("select 1 from org_unit where id = $1", [input.parentId])).length) throw new AppError(400, "Choose where this belongs.");
  const [taken] = await tx.query("select 1 from org_unit where lower(name) = lower($1) and id is distinct from $2", [input.name, input.id ?? null]);
  if (taken) throw new AppError(409, "Another part of the organisation already has this name.", "exists");
  if (input.headId && !(await tx.query("select 1 from membership where id = $1 and status = 'active'", [input.headId])).length) throw new AppError(400, "Choose an active member as head.");
  if (!input.id) {
    const [row] = await tx.query<{ id: string }>("insert into org_unit(tenant_id, name, type, parent_id, head_id) values ($1, $2, $3, $4, $5) returning id", [actor.tenantId, input.name, input.type, input.parentId, input.headId ?? null]);
    await adoptName(tx, input.name);
    return { id: row.id };
  }
  const [unit] = await tx.query<{ name: string; type: string }>("select name, type from org_unit where id = $1", [input.id]);
  if (!unit) throw new AppError(404, "Not found.", "not_found");
  if (unit.type === "group") throw new AppError(400, "Change the organisation's name under Organisation settings.");
  const [loop] = await tx.query("with recursive up as (select id, parent_id from org_unit where id = $1 union select o.id, o.parent_id from org_unit o join up on o.id = up.parent_id) select 1 from up where id = $2", [input.parentId, input.id]);
  if (loop) throw new AppError(400, "A department cannot sit inside itself.");
  await tx.query("update org_unit set name = $2, type = $3, parent_id = $4, head_id = case when $5 then $6 else head_id end where id = $1", [input.id, input.name, input.type, input.parentId, input.headId !== undefined, input.headId ?? null]);
  if (unit.name !== input.name) {
    await renameDepartment(tx, unit.name, input.name);
    await adoptName(tx, input.name);
    // Files and habits keep using the old name for a while.
    await tx.query("insert into department_alias(tenant_id, alias, org_unit_id) select $1, plain_name($2), $3 where not exists (select 1 from org_unit where plain_name(name) = plain_name($2)) on conflict (tenant_id, alias) do update set org_unit_id = excluded.org_unit_id", [actor.tenantId, unit.name, input.id]);
  }
  return { id: input.id };
}

/** Access follows the department name on each record, so a rename has to carry the records with it. */
async function renameDepartment(tx: Tx, from: string, to: string) {
  await tx.query(
    `update record set department = $2, version = version + 1, updated_at = now(),
       data = data || case when data->>'department' = $1 then jsonb_build_object('department', $2::text) else '{}'::jsonb end
                   || case when data->>'businessArea' = $1 then jsonb_build_object('businessArea', $2::text) else '{}'::jsonb end
     where department = $1`, [from, to]);
  await tx.query("update flag set department = $2 where department = $1", [from, to]);
  for (const table of ["update_entry", "kpi", "scorecard", "contract", "strategy_item", "brief_schedule"]) await tx.query(`update ${table} set department = $2 where department = $1`, [from, to]);
}
const filed = ["flag", "update_entry", "kpi", "scorecard", "contract", "strategy_item", "brief_schedule"];
/** Moves everything filed under a spelling of `name` to the department that now answers to it. The database swaps the name itself. */
async function relink(tx: Tx, name: string) {
  try {
    await tx.query("update record set department = department, version = version + 1, updated_at = now() where department is not null and plain_name(department) = plain_name($1) and department <> official_department(tenant_id, department)", [name]);
    for (const table of filed) await tx.query(`update ${table} set department = department where department is not null and plain_name(department) = plain_name($1) and department <> official_department(tenant_id, department)`, [name]);
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new AppError(409, "Two KPIs with the same name would end up in one department. Rename one of them first.", "exists");
    throw error;
  }
}
/** A department's own name beats any other department's old or short name. */
async function adoptName(tx: Tx, name: string) {
  await tx.query("delete from department_alias where alias = plain_name($1)", [name]);
  await relink(tx, name);
}
/** Names on records that match no department. Department heads cannot see these records, so they need linking. */
const unmatched = (tx: Tx) => tx.query<{ name: string; count: number }>(
  `select x.department as name, count(*)::int as count from (select department from record where deleted_at is null union all select department from kpi where active union all select department from strategy_item where archived_at is null
     ${["flag", "update_entry", "scorecard", "contract", "brief_schedule"].map((t) => `union all select department from ${t}`).join(" ")}) x
   where x.department is not null and not exists (select 1 from org_unit o where o.name = x.department) group by x.department order by count(*) desc, x.department limit 200`);
export function linkDepartment(db: Database, actor: Actor, input: { name: string; unitId: string }) {
  requireCapability(actor, "tenant.manage");
  return withTenant(db, actor, (tx) => linkDepartmentIn(tx, actor, input));
}
export async function linkDepartmentIn(tx: Tx, actor: Actor, input: { name: string; unitId: string }) {
  await lock(tx, actor);
  if (!(await tx.query("select 1 from org_unit where id = $1", [input.unitId])).length) throw new AppError(400, "Unknown department.");
  if ((await tx.query("select 1 from org_unit where plain_name(name) = plain_name($1) and id <> $2", [input.name, input.unitId])).length) throw new AppError(409, "Another department has this name.", "exists");
  await tx.query("insert into department_alias(tenant_id, alias, org_unit_id) values ($1, plain_name($2), $3) on conflict (tenant_id, alias) do update set org_unit_id = excluded.org_unit_id", [actor.tenantId, input.name, input.unitId]);
  await relink(tx, input.name);
  return {};
}
export function unlinkDepartment(db: Database, actor: Actor, id: string) {
  requireCapability(actor, "tenant.manage");
  return withTenant(db, actor, async (tx) => {
    if (!(await tx.query("delete from department_alias where id = $1 returning id", [id])).length) throw new AppError(404, "Not found.", "not_found");
    return {};
  });
}

export function deleteUnit(db: Database, actor: Actor, id: string) {
  requireCapability(actor, "tenant.manage");
  return withTenant(db, actor, async (tx) => {
    await lock(tx, actor);
    const [unit] = await tx.query<{ name: string; type: string; children: number; members: number; records: number }>(
      `select name, type, (select count(*)::int from org_unit c where c.parent_id = o.id) as children,
         (select count(*)::int from membership m where m.org_unit_id = o.id and m.status <> 'removed') as members,
         (select count(*)::int from record r where r.department = o.name and r.deleted_at is null) + (select count(*)::int from kpi k where k.department = o.name and k.active)
           + (select count(*)::int from contract c where c.department = o.name) + (select count(*)::int from tracker t where t.unit_id = o.id) + (select count(*)::int from document d where d.unit_id = o.id)
           + (select count(*)::int from strategy_item s where s.department = o.name and s.archived_at is null) as records
       from org_unit o where id = $1`, [id]);
    if (!unit) throw new AppError(404, "Not found.", "not_found");
    if (unit.type === "group") throw new AppError(400, "The organisation itself cannot be deleted.");
    if (unit.children || unit.members || unit.records) {
      throw new AppError(409, `Move its contents first: ${unit.children} units, ${unit.members} people, ${unit.records} records.`, "in_use");
    }
    await tx.query("update membership set org_unit_id = null where org_unit_id = $1", [id]);
    await tx.query("update invitation set org_unit_id = null where org_unit_id = $1", [id]);
    await tx.query("delete from org_unit where id = $1", [id]);
    return {};
  });
}

export function saveRole(db: Database, actor: Actor, input: { key?: string; name: string; permissions: PermissionSet }) {
  requireCapability(actor, "roles.manage");
  assertGrantable(actor, input.permissions);
  return withTenant(db, actor, async (tx) => {
    await lock(tx, actor);
    const [taken] = await tx.query("select 1 from role where lower(name) = lower($1) and key is distinct from $2", [input.name, input.key ?? null]);
    if (taken) throw new AppError(409, "Another role already has this name.", "exists");
    if (!input.key) {
      const key = `custom_${crypto.randomUUID().slice(0, 8)}`;
      await tx.query("insert into role(tenant_id, key, name, permissions) values ($1, $2, $3, $4::jsonb)", [actor.tenantId, key, input.name, JSON.stringify(input.permissions)]);
      return { key };
    }
    if (input.key === "super_admin") throw new AppError(403, "The Super Administrator role cannot be changed.", "forbidden");
    if (input.key === actor.roleKey) throw new AppError(403, "You cannot change your own role. Ask another administrator.", "forbidden");
    const [role] = await tx.query<{ permissions: PermissionSet }>("select permissions from role where key = $1", [input.key]);
    if (!role) throw new AppError(404, "Role not found.", "not_found");
    assertGrantable(actor, role.permissions);
    await tx.query("update role set name = $2, permissions = $3::jsonb where key = $1", [input.key, input.name, JSON.stringify(input.permissions)]);
    await assertAdministratorRemains(tx);
    return { key: input.key };
  });
}

export function deleteRole(db: Database, actor: Actor, key: string) {
  requireCapability(actor, "roles.manage");
  return withTenant(db, actor, async (tx) => {
    await lock(tx, actor);
    const [role] = await tx.query<{ is_system: boolean; permissions: PermissionSet }>("select is_system, permissions from role where key = $1", [key]);
    if (!role) throw new AppError(404, "Role not found.", "not_found");
    if (role.is_system) throw new AppError(400, "Built-in roles cannot be deleted.");
    assertGrantable(actor, role.permissions);
    // Past members and invitations keep a reference to their role, so those count as use as well.
    const [used] = await tx.query("select 1 from membership where role_key = $1 union all select 1 from invitation where role_key = $1 limit 1", [key]);
    if (used) throw new AppError(409, "This role is or has been in use, so it is kept for the record.", "in_use");
    await tx.query("delete from role where key = $1", [key]);
    return {};
  });
}

export interface TenantChange { name: string; currency: string; timezone: string; requireMfa: boolean; emailDetails: boolean }

export function updateTenant(db: Database, actor: Actor, change: TenantChange, actorHasMfa: boolean) {
  requireCapability(actor, "tenant.manage");
  try {
    new Intl.DateTimeFormat("en", { timeZone: change.timezone });
  } catch {
    throw new AppError(400, "Unknown time zone.");
  }
  if (change.requireMfa && !actorHasMfa) throw new AppError(400, "Turn on two-step verification for yourself first, or you would be locked out.", "mfa_first");
  return withTenant(db, actor, async (tx) => {
    await lock(tx, actor);
    const [taken] = await tx.query("select 1 from org_unit where lower(name) = lower($1) and type <> 'group'", [change.name]);
    if (taken) throw new AppError(409, "A department already has this name.", "exists");
    const [root] = await tx.query<{ id: string; name: string }>("select id, name from org_unit where type = 'group' and parent_id is null");
    await tx.query("update tenant set name = $1, currency = $2, timezone = $3, require_mfa = $4, settings = settings || jsonb_build_object('emailDetails', $5::boolean)", [change.name, change.currency, change.timezone, change.requireMfa, change.emailDetails]);
    if (root && root.name !== change.name) {
      await tx.query("update org_unit set name = $2 where id = $1", [root.id, change.name]);
      await renameDepartment(tx, root.name, change.name);
    }
    return {};
  });
}

interface AuditRow { id: string; at: string; action: string; entity: string; entityId: string; actor: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null }
const noise = new Set(["updated_at", "updated_by", "created_at", "created_by", "version", "tenant_id", "participants"]);

/** Flattens a record's data, so the log reads as field changes instead of raw rows. */
const flat = (row: Record<string, unknown> | null) => {
  const { data, ...rest } = row ?? {};
  return { ...rest, ...((data as Record<string, unknown> | undefined) ?? {}) } as Record<string, unknown>;
};

export function readPolicy(db: Database, actor: Actor) {
  requireCapability(actor, "tenant.manage");
  return withTenant(db, actor, async (tx) => ({ policy: (await getPolicy(tx, actor.tenantId)).policy, people: await tx.query("select id, display_name as name from membership where status = 'active' order by display_name") }));
}

/** How reminders, escalations and response deadlines work. New deadlines apply to issues raised from now on. */
export function savePolicy(db: Database, actor: Actor, policy: Policy) {
  requireCapability(actor, "tenant.manage");
  return withTenant(db, actor, async (tx) => {
    const people = [...new Set([policy.executiveId, policy.issueOwnerId, policy.confidentialOwnerId].filter((v): v is string => Boolean(v)))];
    if (people.length && (await tx.query("select 1 from membership where id = any($1::text[]) and status = 'active'", [people])).length !== people.length) throw new AppError(400, "Choose active members only.");
    await tx.query("update tenant set settings = settings || jsonb_build_object('policy', $1::jsonb)", [JSON.stringify(policy)]);
    return {};
  });
}

const references = new Set(["role_key", "org_unit_id", "parent_id", "manager_id", "invited_by", "head_id", "assigned_by", "approver_id", "escalate_to", "verified_by", "reporter_id", "owner_id", "closed_by"]);

/** Names for the ids and keys stored in log entries, including things that have since been deleted. */
async function namesFor(tx: Tx, rows: AuditRow[]) {
  const ids = [...new Set(rows.flatMap((r) => [r.before, r.after]).flatMap((row) => [...references].map((k) => row?.[k])).filter((v): v is string => typeof v === "string"))];
  if (!ids.length) return new Map<string, string>();
  const found = await tx.query<{ id: string; name: string }>(
    `select entity_id as id, before->>'name' as name from audit_log where action = 'delete' and entity in ('org_unit', 'role') and entity_id = any($1::text[])
     union all select id, name from org_unit where id = any($1::text[])
     union all select key, name from role where key = any($1::text[])
     union all select id, display_name from membership where id = any($1::text[])`, [ids]);
  return new Map(found.map((r) => [r.id, r.name]));
}

export function listAudit(db: Database, actor: Actor, filter: { before?: number; kind?: string; limit?: number }) {
  requireCapability(actor, "audit.read");
  // The log holds record contents, so it follows the same read rights as the records themselves.
  const readable = collections.filter((c) => scopeFor(actor.permissions, c, "read") === "all").map((c) => `record:${c}`);
  if (scopeFor(actor.permissions, "actions", "read") === "all") readable.push("commitment");
  if (actor.permissions.resources.issues?.read === "all") readable.push("flag");
  if (scopeFor(actor.permissions, "kpis", "read") === "all") readable.push("kpi", "kpi_reading", "scorecard", "strategy_item");
  if (scopeFor(actor.permissions, "opportunities", "read") === "all") readable.push("contract", "contract_period", "contract_pack");
  if (can(actor.permissions, "requests.view_all")) readable.push("workflow_run", "approval");
  const size = filter.limit ?? 50;
  return withTenant(db, actor, async (tx) => {
    const rows = await tx.query<AuditRow>(
      `select a.id::text as id, a.at, a.action, a.entity, a.entity_id as "entityId", m.display_name as actor, a.before, a.after
       from audit_log a left join membership m on m.id = a.actor_id
       where ((a.entity not like 'record:%' and a.entity not in ('commitment', 'flag', 'kpi', 'kpi_reading', 'scorecard', 'contract', 'contract_period', 'contract_pack', 'tracker', 'tracker_row', 'workflow_run', 'approval', 'meeting_outcome', 'strategy_item')) or a.entity = any($1::text[])
         -- Private trackers stay private here too.
         or (a.entity in ('tracker', 'tracker_row') and exists (select 1 from tracker t where t.audience = 'everyone' and t.id = coalesce(coalesce(a.after, a.before)->>'tracker_id', a.entity_id)))) and ($2::bigint is null or a.id < $2) and ($3::text is null or a.entity = $3)
       order by a.id desc limit $4`, [readable, filter.before ?? null, filter.kind ?? null, size + 1]);
    const names = await namesFor(tx, rows);
    const shown = (field: string, value: unknown) => (references.has(field) && typeof value === "string" ? names.get(value) ?? value : value ?? null);
    const entries = rows.slice(0, size).map(({ before, after, ...row }) => {
      const from = flat(before), to = flat(after);
      const fields = [...new Set([...Object.keys(from), ...Object.keys(to)])].filter((k) => !noise.has(k) && k !== "id" && !(k === "owner_id" && row.entity.startsWith("record:")));
      const label = [to, from].map((r) => r.title ?? r.name ?? r.display_name ?? r.label ?? r.account ?? r.category).find((v) => typeof v === "string") ?? row.entityId;
      return {
        ...row, label, action: from.deleted_at == null && to.deleted_at != null ? "delete" : from.deleted_at != null && to.deleted_at === null ? "restore" : row.action,
        changes: before && after ? fields.filter((k) => JSON.stringify(from[k]) !== JSON.stringify(to[k])).map((field) => ({ field, from: shown(field, from[field]), to: shown(field, to[field]) })) : [],
      };
    });
    return { entries, next: rows.length > size ? Number(rows[size - 1].id) : null };
  });
}
