import { actorRoute } from "@/server/http";
import { kpiSchema, listKpis, saveKpi } from "@/server/kpis";

export const GET = actorRoute(async (_request, db, actor) => ({ kpis: await listKpis(db, actor) }));
export const POST = actorRoute(async (request, db, actor) => saveKpi(db, actor, kpiSchema.parse(await request.json())));
