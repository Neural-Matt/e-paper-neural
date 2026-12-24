import { actorRoute, limit } from "@/server/http";
import { importKpis, kpiImportSchema } from "@/server/kpi-import";

/** Departments, KPIs and past figures from one file. With `preview`, nothing is saved. */
export const POST = actorRoute(async (request, db, actor) => {
  await limit(db, `kpi-import:${actor.membershipId}`, 20, 60);
  return importKpis(db, actor, kpiImportSchema.parse(await request.json()));
});
