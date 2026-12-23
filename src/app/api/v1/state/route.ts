import { z } from "zod";
import { actorRoute } from "@/server/http";
import { withTenant } from "@/server/tenancy";

const body = z.object({ key: z.enum(["reviewed"]), value: z.array(z.string().max(300)).max(2000) });

/** Saves a personal preference for the signed-in member. */
export const PUT = actorRoute(async (request, db, actor) => {
  const { key, value } = body.parse(await request.json());
  await withTenant(db, actor, (tx) =>
    tx.query("insert into member_state(tenant_id, membership_id, key, value) values ($1, $2, $3, $4::jsonb) on conflict (tenant_id, membership_id, key) do update set value = excluded.value, updated_at = now()", [actor.tenantId, actor.membershipId, key, JSON.stringify(value)]));
  return {};
});
