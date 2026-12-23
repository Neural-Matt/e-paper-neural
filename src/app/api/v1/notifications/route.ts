import { z } from "zod";
import { actorRoute } from "@/server/http";
import { withTenant } from "@/server/tenancy";

/** The newest notifications, without archived or snoozed ones unless asked for. */
export const GET = actorRoute(async (request, db, actor) => {
  const everything = new URL(request.url).searchParams.get("view") === "all";
  return {
    notifications: await withTenant(db, actor, (tx) =>
      tx.query(
        `select id, kind, category, title, body, link, critical, meta, read_at, acknowledged_at, archived_at, snoozed_until, created_at from notification
         where membership_id = $1 and ($2 or (archived_at is null and coalesce(snoozed_until, now()) <= now())) order by greatest(created_at, coalesce(snoozed_until, created_at)) desc limit 300`, [actor.membershipId, everything])),
  };
});

const body = z.object({
  ids: z.array(z.string().max(100)).min(1).max(300),
  action: z.enum(["read", "unread", "acknowledge", "archive", "restore", "snooze"]).default("read"),
  until: z.iso.datetime().optional(),
});
const changes = {
  read: "read_at = coalesce(read_at, now())", unread: "read_at = null", acknowledge: "read_at = coalesce(read_at, now()), acknowledged_at = coalesce(acknowledged_at, now())",
  archive: "read_at = coalesce(read_at, now()), archived_at = now()", restore: "archived_at = null, snoozed_until = null", snooze: "snoozed_until = $3::timestamptz",
};

/** Changes only the caller's own notifications. Deadlines and obligations behind them are not affected. */
export const POST = actorRoute(async (request, db, actor) => {
  const { ids, action, until } = body.parse(await request.json());
  if (action === "snooze" && !until) return Response.json({ ok: false, error: "Choose when to be reminded." }, { status: 400 });
  await withTenant(db, actor, (tx) => tx.query(`update notification set ${changes[action]} where membership_id = $1 and id = any($2::text[])`, action === "snooze" ? [actor.membershipId, ids, until] : [actor.membershipId, ids]));
  return {};
});
