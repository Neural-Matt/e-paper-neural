import { z } from "zod";
import { actorRoute } from "@/server/http";
import { withTenant } from "@/server/tenancy";

export const GET = actorRoute(async (_request, db, actor) => ({
  notifications: await withTenant(db, actor, (tx) =>
    tx.query("select id, kind, title, body, link, read_at, created_at from notification where membership_id = $1 order by created_at desc limit 100", [actor.membershipId]),
  ),
}));

/** Marks the caller's own notifications as read. The underlying deadline is not affected. */
export const POST = actorRoute(async (request, db, actor) => {
  const { ids } = z.object({ ids: z.array(z.string().max(100)).min(1).max(100) }).parse(await request.json());
  await withTenant(db, actor, (tx) => tx.query("update notification set read_at = coalesce(read_at, now()) where membership_id = $1 and id = any($2::text[])", [actor.membershipId, ids]));
  return {};
});
