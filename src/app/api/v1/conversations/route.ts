import { changeConversation, conversationSchema, listConversations, startConversation, startSchema } from "@/server/messages";
import { actorRoute } from "@/server/http";

export const GET = actorRoute((_request, db, actor) => listConversations(db, actor));
export const POST = actorRoute(async (request, db, actor) => startConversation(db, actor, startSchema.parse(await request.json())));
export const PATCH = actorRoute(async (request, db, actor) => changeConversation(db, actor, conversationSchema.parse(await request.json())));
