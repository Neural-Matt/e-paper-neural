import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { allowAccountCreation, getAuth } from "./auth";
import type { Database } from "./db";
import { can, defaultRoles, PermissionSet } from "./permissions";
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
export async function createOrganisation(db: Database, input: { setupCode: string; organisation: string; name: string; email: string; password: string }) {
  if (!setupCodeValid(input.setupCode)) throw new AppError(403, "That setup code is not valid.", "bad_setup_code");
  const userId = await createAccount(db, input);
  try {
    return await createTenant(db, { name: input.organisation, userId, displayName: input.name, email: input.email.toLowerCase() });
  } catch (error) {
    await db.query("delete from auth_user where id = $1", [userId]);
    throw error;
  }
}

const rank = { none: 0, own: 1, department: 2, all: 3 };
/** Nobody may hand out more access than they hold themselves. */
export function assertGrantable(actor: Actor, target: PermissionSet) {
  const wider = Object.entries(target.resources).some(([resource, access]) => {
    const mine = actor.permissions.resources[resource as keyof PermissionSet["resources"]];
    return rank[access!.read] > rank[mine?.read ?? "none"] || rank[access!.write] > rank[mine?.write ?? "none"];
  });
  if (wider || target.capabilities.some((c) => !can(actor.permissions, c))) throw new AppError(403, "You cannot grant more access than you have.", "forbidden");
}

export async function invite(db: Database, actor: Actor, input: { email: string; name: string; role: string; orgUnitId?: string }) {
  requireCapability(actor, "members.manage");
  const token = randomBytes(32).toString("base64url");
  const email = input.email.toLowerCase();
  return withTenant(db, actor, async (tx) => {
    const [role] = await tx.query<{ permissions: PermissionSet }>("select permissions from role where key = $1", [input.role]);
    if (!role) throw new AppError(400, "Unknown role.");
    assertGrantable(actor, role.permissions);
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
