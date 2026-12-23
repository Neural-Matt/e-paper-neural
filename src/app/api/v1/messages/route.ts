import { z } from "zod";
import { actorRoute, limit } from "@/server/http";
import { changeMessage, messageSchema, messageVersions, readMessages, sendMessage, sendSchema } from "@/server/messages";

const number = z.coerce.number().int().positive().optional();
const query = z.object({ conversation: z.string().max(100).optional(), after: number, before: number, versions: number });

export const GET = actorRoute(async (request, db, actor) => {
  const q = query.parse(Object.fromEntries(new URL(request.url).searchParams));
  return q.versions ? { versions: await messageVersions(db, actor, q.versions) } : readMessages(db, actor, q.conversation ?? "", q);
});
export const POST = actorRoute(async (request, db, actor) => {
  await limit(db, `message:${actor.membershipId}`, 60, 60);
  return sendMessage(db, actor, sendSchema.parse(await request.json()));
});
export const PATCH = actorRoute(async (request, db, actor) => changeMessage(db, actor, messageSchema.parse(await request.json())));
