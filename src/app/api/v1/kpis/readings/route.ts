import { z } from "zod";
import { actorRoute } from "@/server/http";
import { readingSchema, recordReading, validateReading } from "@/server/kpis";
import { isDay } from "@/server/policy";

export const POST = actorRoute(async (request, db, actor) => recordReading(db, actor, readingSchema.parse(await request.json())));
/** Confirms a figure. Only the KPI's validator may, and never for their own entry. */
export const PATCH = actorRoute(async (request, db, actor) => {
  const input = z.object({ kpiId: z.string().min(1).max(100), period: z.string().refine(isDay, "Choose a valid period.") }).parse(await request.json());
  return validateReading(db, actor, input.kpiId, input.period);
});
