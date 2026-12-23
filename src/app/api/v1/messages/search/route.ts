import { actorRoute } from "@/server/http";
import { searchMessages } from "@/server/messages";

export const GET = actorRoute(async (request, db, actor) => {
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") ?? "").slice(0, 200), saved = params.get("saved") === "1";
  return { results: q.trim().length > 1 || saved ? await searchMessages(db, actor, q, saved) : [] };
});
