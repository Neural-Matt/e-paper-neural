import { actorRoute } from "@/server/http";
import { defaultQuestions, saveTemplate, templateSchema } from "@/server/updates";

export const GET = actorRoute(async () => ({ questions: defaultQuestions }));
export const PUT = actorRoute(async (request, db, actor) => saveTemplate(db, actor, templateSchema.parse(await request.json())));
