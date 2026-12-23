import { z } from "zod";
import { actorRoute } from "@/server/http";
import { withTenant } from "@/server/tenancy";

const body = z.object({ email: z.enum(["on", "off"]), digest: z.enum(["on", "off"]) });
const defaults = { email: "on", digest: "on" };

/** How the signed-in member wants to be told things. Critical alerts are always emailed. */
export const GET = actorRoute(async (_request, db, actor) => {
  const [row] = await withTenant(db, actor, (tx) => tx.query<{ value: object }>("select value from member_state where membership_id = $1 and key = 'notify'", [actor.membershipId]));
  return { preferences: { ...defaults, ...row?.value } };
});
export const PUT = actorRoute(async (request, db, actor) => {
  const value = body.parse(await request.json());
  await withTenant(db, actor, (tx) =>
    tx.query("insert into member_state(tenant_id, membership_id, key, value) values ($1, $2, 'notify', $3::jsonb) on conflict (tenant_id, membership_id, key) do update set value = excluded.value, updated_at = now()", [actor.tenantId, actor.membershipId, JSON.stringify(value)]));
  return {};
});
