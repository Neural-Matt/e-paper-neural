import { z } from "zod";
import { actorRoute } from "@/server/http";
import { deleteRecord, listRecords, saveRecord } from "@/server/records";

const save = z.object({ collection: z.string().max(50), data: z.record(z.string(), z.unknown()), expectedVersion: z.number().int().positive().optional() });
const remove = z.object({ collection: z.string().max(50), id: z.string().min(1).max(200) });

export const GET = actorRoute(async (_request, db, actor) => ({ records: await listRecords(db, actor) }));
export const PUT = actorRoute(async (request, db, actor) => {
  const body = save.parse(await request.json());
  return { record: await saveRecord(db, actor, body.collection, body.data, body.expectedVersion) };
});
export const DELETE = actorRoute(async (request, db, actor) => {
  const body = remove.parse(await request.json());
  await deleteRecord(db, actor, body.collection, body.id);
  return {};
});
