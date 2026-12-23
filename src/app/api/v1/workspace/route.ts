import { databaseConfigured, getDb } from "@/server/db";
import { currentActor, currentUser, errorResponse } from "@/server/http";
import { scopeFor } from "@/server/permissions";
import { listRecords } from "@/server/records";
import { listTenants, withTenant } from "@/server/tenancy";

/** Everything the signed-in member may see, in one request. */
export async function GET(request: Request) {
  if (!databaseConfigured()) return Response.json({ ok: true, mode: "browser" });
  try {
    const db = await getDb();
    const user = await currentUser(request, db);
    const actor = await currentActor(request, db);
    const [records, tenants, rest] = await Promise.all([
      listRecords(db, actor),
      listTenants(db, user.id),
      withTenant(db, actor, async (tx) => {
        const all = scopeFor(actor.permissions, "users", "read") === "all";
        const [tenant] = await tx.query("select id, name, currency, timezone from tenant");
        const [role] = await tx.query<{ name: string }>("select name from role where key = $1", [actor.roleKey]);
        // People outside the organisation (consultants, partners) see only themselves.
        const members = await tx.query(
          `select m.id, m.display_name as name, m.email, coalesce(nullif(m.job_title, ''), r.name) as role, coalesce(o.name, '') as department
           from membership m join role r on r.key = m.role_key left join org_unit o on o.id = m.org_unit_id
           where m.status = 'active' and ($1 or m.id = $2) order by m.display_name`, [all, actor.membershipId]);
        const units = all
          ? await tx.query("select o.id, o.name, (select m.display_name from membership m where m.org_unit_id = o.id and m.status = 'active' and m.role_key = 'head_of_department' order by m.created_at limit 1) as head from org_unit o where o.type <> 'group' order by o.name")
          : [];
        const [state] = await tx.query<{ value: string[] }>("select value from member_state where membership_id = $1 and key = 'reviewed'", [actor.membershipId]);
        return { tenant, members, units, reviewed: state?.value ?? [], roleName: role.name };
      }),
    ]);
    const { roleName, ...workspace } = rest;
    return Response.json(
      {
        ok: true, mode: "shared", ...workspace, tenants, records,
        user: { name: actor.name, email: user.email, twoFactorEnabled: Boolean(user.twoFactorEnabled) },
        member: { id: actor.membershipId, role: actor.roleKey, roleName, permissions: actor.permissions },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
