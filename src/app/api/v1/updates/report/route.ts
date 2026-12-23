import { actorRoute } from "@/server/http";
import { consolidate } from "@/server/updates";

export const GET = actorRoute(async (request, db, actor) => {
  const params = new URL(request.url).searchParams;
  return { report: await consolidate(db, actor, params.get("template") ?? "", params.get("period") ?? "") };
});
