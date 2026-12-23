import { z } from "zod";
import { listBriefs, makeNow, readBrief, saveSchedule, scheduleSchema, shareBrief } from "@/server/briefs";
import { actorRoute, limit } from "@/server/http";

const id = z.string().min(1).max(100);
const change = z.discriminatedUnion("action", [z.object({ action: z.literal("make"), scheduleId: id }), z.object({ action: z.literal("share"), id, people: z.array(id).max(100) })]);
export const GET = actorRoute(async (request, db, actor) => {
  const open = new URL(request.url).searchParams.get("id");
  return open ? readBrief(db, actor, open) : listBriefs(db, actor);
});
export const POST = actorRoute(async (request, db, actor) => saveSchedule(db, actor, scheduleSchema.parse(await request.json())));
export const PATCH = actorRoute(async (request, db, actor) => {
  const input = change.parse(await request.json());
  if (input.action === "share") return shareBrief(db, actor, input.id, input.people);
  await limit(db, `brief:${actor.membershipId}`, 10, 600);
  return makeNow(db, actor, input.scheduleId);
});
