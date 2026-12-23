import { actorRoute } from "@/server/http";
import { actOnMeeting, listMeetings, meetingActionSchema, meetingSchema, readMeeting, saveMeeting, suggestAgenda } from "@/server/meetings";

export const GET = actorRoute(async (request, db, actor) => {
  const q = new URL(request.url).searchParams, id = q.get("id");
  if (!id) return { meetings: await listMeetings(db, actor) };
  return q.has("agenda") ? suggestAgenda(db, actor, id) : readMeeting(db, actor, id);
});
export const POST = actorRoute(async (request, db, actor) => saveMeeting(db, actor, meetingSchema.parse(await request.json())));
export const PATCH = actorRoute(async (request, db, actor) => actOnMeeting(db, actor, meetingActionSchema.parse(await request.json())));
