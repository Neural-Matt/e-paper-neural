import { z } from "zod";
import { actorRoute } from "@/server/http";
import { rowHistory } from "@/server/trackers";

export const GET = actorRoute(async (request, db, actor) => {
  const { tracker, row } = z.object({ tracker: z.string().min(1).max(100), row: z.string().min(1).max(100) }).parse(Object.fromEntries(new URL(request.url).searchParams));
  return { history: await rowHistory(db, actor, tracker, row) };
});
