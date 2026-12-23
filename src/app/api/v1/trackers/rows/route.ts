import { z } from "zod";
import { actorRoute } from "@/server/http";
import { requireCapability } from "@/server/tenancy";
import { deleteRows, saveRows } from "@/server/trackers";

const id = z.string().min(1).max(100);
export const POST = actorRoute(async (request, db, actor) => {
  const input = z.object({ trackerId: id, imported: z.boolean().default(false), rows: z.array(z.object({ id: id.optional(), version: z.number().int().optional(), data: z.record(z.string(), z.unknown()) })).min(1).max(20_000) }).parse(await request.json());
  if (input.imported || input.rows.filter((r) => !r.id).length > 500) requireCapability(actor, "data.import");
  return saveRows(db, actor, input.trackerId, input.rows);
});
export const DELETE = actorRoute(async (request, db, actor) => {
  const input = z.object({ trackerId: id, ids: z.array(id).min(1).max(20_000), restore: z.boolean().default(false) }).parse(await request.json());
  return deleteRows(db, actor, input.trackerId, input.ids, input.restore);
});
