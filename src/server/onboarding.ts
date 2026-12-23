import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { allowAccountCreation, getAuth } from "./auth";
import type { Database, Tx } from "./db";
import { notify } from "./notify";
import { assignable, covers, defaultRoles, PermissionSet } from "./permissions";
import { Actor, AppError, createTenant, requireCapability, withTenant } from "./tenancy";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

export function setupCodeValid(code: string) {
  const expected = process.env.TITAN_SETUP_CODE;
  return Boolean(expected && expected.length >= 12) && timingSafeEqual(Buffer.from(hash(code)), Buffer.from(hash(expected!)));
}

async function createAccount(db: Database, input: { name: string; email: string; password: string }) {
  const [existing] = await db.query("select 1 from auth_user where email = $1", [input.email.toLowerCase()]);
  if (existing) throw new AppError(409, "An account with this email already exists. Sign in instead.", "account_exists");
  const { user } = await allowAccountCreation(() => getAuth(db).api.signUpEmail({ body: input }));
  return user.id;
}

/** Creates an organisation and its first administrator. Needs the setup code, so strangers cannot claim a deployment. */
export async function createOrganisation(db: Database, input: { setupCode: string; organisation: string; name: string; email: string; password: string; requireMfa?: boolean }) {
  if (!setupCodeValid(input.setupCode)) throw new AppError(403, "That setup code is not valid.", "bad_setup_code");
  const userId = await createAccount(db, input);
  try {
    return await createTenant(db, { name: input.organisation, userId, displayName: input.name, email: input.email.toLowerCase(), requireMfa: input.requireMfa });
  } catch (error) {
    await db.query("delete from auth_user where id = $1", [userId]);
    throw error;
  }
}

/** Nobody may hand out more access than they hold themselves. */
export function assertGrantable(actor: Actor, target: PermissionSet) {
  if (!covers(actor.permissions, target)) throw new AppError(403, "You cannot grant more access than you have.", "forbidden");
}
/**
 * Giving someone a role and a place. People who only run accounts may give ordinary roles without holding that access,
 * but not at the top of the organisation, where "their department" would mean everything.
 */
export async function assertAssignable(tx: Tx, actor: Actor, target: PermissionSet, unitId?: string | null) {
  if (covers(actor.permissions, target)) return;
  if (!assignable(actor.permissions, target)) throw new AppError(403, "You cannot grant more access than you have.", "forbidden");
  if (unitId && (await tx.query("select 1 from org_unit where id = $1 and type = 'group'", [unitId])).length) throw new AppError(403, "Choose a department. Only someone with full access can place people at the top of the organisation.", "forbidden");
}
/** Tells the Super Administrators when anyone else gives out access, so a made-up account is noticed. */
export async function reportAssignment(tx: Tx, actor: Actor, what: string, key: string) {
  if (actor.roleKey === "super_admin") return;
  for (const m of await tx.query<{ id: string }>("select id from membership where role_key = 'super_admin' and status = 'active' and id <> $1", [actor.membershipId])) {
    await notify(tx, actor.tenantId, { to: m.id, kind: "access_given", category: "system", critical: true, title: `${actor.name} ${what}`, body: "Check that you expected this.", link: "/administration", key: `access:${key}` });
  }
}

export async function invite(db: Database, actor: Actor, input: { email: string; name: string; role: string; orgUnitId?: string }) {
  requireCapability(actor, "members.manage");
  const token = randomBytes(32).toString("base64url");
  const email = input.email.toLowerCase();
  return withTenant(db, actor, async (tx) => {
    const [role] = await tx.query<{ name: string; permissions: PermissionSet }>("select name, permissions from role where key = $1", [input.role]);
    if (!role) throw new AppError(400, "Unknown role.");
    await assertAssignable(tx, actor, role.permissions, input.orgUnitId);
    if (input.orgUnitId && !(await tx.query("select 1 from org_unit where id = $1", [input.orgUnitId])).length) throw new AppError(400, "Unknown department.");
    const [taken] = await tx.query("select 1 from membership where status <> 'removed' and (lower(email) = $1 or lower(display_name) = lower($2))", [email, input.name]);
    if (taken) throw new AppError(409, "Someone with that name or email is already a member.", "exists");
    // A new invitation replaces any earlier one for the same address.
    await tx.query("update invitation set expires_at = now() where lower(email) = $1 and accepted_at is null", [email]);
    const [row] = await tx.query<{ id: string }>(
      `insert into invitation(tenant_id, email, display_name, role_key, org_unit_id, token_hash, invited_by, expires_at)
       values ($1, $2, $3, $4, $5, $6, $7, now() + interval '7 days') returning id`,
      [actor.tenantId, email, input.name, input.role, input.orgUnitId ?? null, hash(token), actor.membershipId],
    );
    await reportAssignment(tx, actor, `invited ${input.name} as ${role.name}`, `invite:${row.id}`);
    return { id: row.id, token };
  });
}

/** Accepts an invitation with a new account, or with the signed-in account when its email matches. */
export async function acceptInvitation(db: Database, token: string, who: { password: string } | { userId: string; email: string }) {
  const [found] = await db.query<{ id: string; tenant_id: string; email: string; display_name: string }>(
    "select id, tenant_id, email, display_name from invitation where token_hash = $1 and accepted_at is null and expires_at > now()", [hash(token)],
  );
  if (!found) throw new AppError(404, "This invitation has expired or was already used.", "bad_invitation");
  if ("userId" in who && who.email.toLowerCase() !== found.email.toLowerCase()) throw new AppError(403, "This invitation was sent to a different email address.", "forbidden");
  const created = "password" in who;
  const userId = created ? await createAccount(db, { name: found.display_name, email: found.email, password: who.password }) : who.userId;
  try {
    return await db.transaction(async (tx) => {
      const [claimed] = await tx.query<{ role_key: string; org_unit_id: string | null }>("update invitation set accepted_at = now() where id = $1 and accepted_at is null returning role_key, org_unit_id", [found.id]);
      if (!claimed) throw new AppError(409, "This invitation was already used.", "bad_invitation");
      await tx.query("insert into membership(tenant_id, user_id, display_name, email, role_key, org_unit_id) values ($1, $2, $3, $4, $5, $6)", [
        found.tenant_id, userId, found.display_name, found.email, claimed.role_key, claimed.org_unit_id,
      ]);
      return { tenantId: found.tenant_id, email: found.email };
    });
  } catch (error) {
    if (created) await db.query("delete from auth_user where id = $1", [userId]);
    throw error;
  }
}

export const roleKeys = defaultRoles.map((r) => r.key);
