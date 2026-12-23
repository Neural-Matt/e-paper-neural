import { z } from "zod";
import { actorRoute } from "@/server/http";
import { saveMany } from "@/server/records";
import { requireCapability } from "@/server/tenancy";

const body = z.object({ items: z.array(z.object({ collection: z.string().max(50), data: z.record(z.string(), z.unknown()) })).min(1).max(5000) });

export const POST = actorRoute(async (request, db, actor) => {
  requireCapability(actor, "data.import");
  return { records: await saveMany(db, actor, body.parse(await request.json()).items) };
});
