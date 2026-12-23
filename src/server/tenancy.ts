import type { Database, Tx } from "./db";
import { can, Capability, defaultRoles, PermissionSet } from "./permissions";

export class AppError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409, message: string, public code = "error") {
    super(message);
  }
}

/** Who is acting, resolved on the server from the session. Never built from request input. */
export interface Actor {
  tenantId: string;
  membershipId: string;
  userId: string;
  name: string;
  roleKey: string;
  permissions: PermissionSet;
  /** Names of the actor's unit and every unit below it. */
  departments: string[];
}

export function requireCapability(actor: Actor, capability: Capability) {
  if (!can(actor.permissions, capability)) throw new AppError(403, "You do not have permission to do this.", "forbidden");
}

/** Runs `fn` as the restricted database role, able to see only this tenant's rows. */
export function withTenant<T>(db: Database, who: { tenantId: string; membershipId?: string }, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('app.tenant_id', $1, true), set_config('app.actor_id', $2, true)", [who.tenantId, who.membershipId ?? ""]);
    await tx.query("set local role titan_app");
    return fn(tx);
  });
}

export async function createTenant(db: Database, input: { name: string; userId: string; displayName: string; email: string; currency?: string; timezone?: string; requireMfa?: boolean }) {
  return db.transaction(async (tx) => {
    const [tenant] = await tx.query<{ id: string }>("insert into tenant(name, currency, timezone, require_mfa) values ($1, $2, $3, $4) returning id", [
      input.name, input.currency ?? "ZMW", input.timezone ?? "Africa/Lusaka", input.requireMfa ?? false,
    ]);
    for (const role of defaultRoles) {
      await tx.query("insert into role(tenant_id, key, name, permissions, is_system) values ($1, $2, $3, $4::jsonb, true)", [tenant.id, role.key, role.name, JSON.stringify(role.permissions)]);
    }
    const [unit] = await tx.query<{ id: string }>("insert into org_unit(tenant_id, name, type) values ($1, $2, 'group') returning id", [tenant.id, input.name]);
    const [member] = await tx.query<{ id: string }>(
      "insert into membership(tenant_id, user_id, display_name, email, role_key, org_unit_id) values ($1, $2, $3, $4, 'super_admin', $5) returning id",
      [tenant.id, input.userId, input.displayName, input.email, unit.id],
    );
    return { tenantId: tenant.id, membershipId: member.id };
  });
}

export async function listTenants(db: Database, userId: string) {
  return db.query<{ id: string; name: string; role: string }>(
    `select t.id, t.name, r.name as role from membership m join tenant t on t.id = m.tenant_id
     join role r on r.tenant_id = m.tenant_id and r.key = m.role_key
     where m.user_id = $1 and m.status = 'active' order by t.name`,
    [userId],
  );
}

/** Resolves an active membership. A requested tenant the user does not belong to is refused, not silently swapped. */
export async function resolveActor(db: Database, user: { id: string; twoFactorEnabled?: boolean | null }, requestedTenant?: string): Promise<Actor> {
  const rows = await db.query<{ tenant_id: string; id: string; display_name: string; role_key: string; permissions: PermissionSet; org_unit_id: string | null; require_mfa: boolean }>(
    `select m.tenant_id, m.id, m.display_name, m.role_key, r.permissions, m.org_unit_id, t.require_mfa
     from membership m join role r on r.tenant_id = m.tenant_id and r.key = m.role_key join tenant t on t.id = m.tenant_id
     where m.user_id = $1 and m.status = 'active' and ($2::text is null or m.tenant_id = $2) order by m.created_at limit 1`,
    [user.id, requestedTenant ?? null],
  );
  const row = rows[0];
  if (!row) throw new AppError(403, "You are not a member of this organisation.", "no_membership");
  if (row.require_mfa && !user.twoFactorEnabled) throw new AppError(403, "This organisation requires two-step verification.", "mfa_required");
  const units = row.org_unit_id
    ? await db.query<{ name: string }>(
        `with recursive tree as (
           select id, name from org_unit where tenant_id = $1 and id = $2
           union select o.id, o.name from org_unit o join tree on o.parent_id = tree.id where o.tenant_id = $1
         ) select name from tree`,
        [row.tenant_id, row.org_unit_id],
      )
    : [];
  return {
    tenantId: row.tenant_id, membershipId: row.id, userId: user.id, name: row.display_name,
    roleKey: row.role_key, permissions: row.permissions, departments: units.map((u) => u.name),
  };
}
