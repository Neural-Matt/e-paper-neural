import { z } from "zod";
import { actorRoute } from "@/server/http";
import { actOnDocument, documentActionSchema, documentSchema, listDocuments, readDocument, saveDocument } from "@/server/knowledge";

export const GET = actorRoute(async (request, db, actor) => {
  const q = new URL(request.url).searchParams, id = q.get("id");
  return id ? readDocument(db, actor, id, z.coerce.number().int().positive().optional().parse(q.get("version") ?? undefined)) : { documents: await listDocuments(db, actor) };
});
export const POST = actorRoute(async (request, db, actor) => {
  const { document, body, note } = z.object({ document: documentSchema, body: z.string().max(500_000).optional(), note: z.string().trim().max(1000).default("") }).parse(await request.json());
  return saveDocument(db, actor, document, body, note);
});
export const PATCH = actorRoute(async (request, db, actor) => actOnDocument(db, actor, documentActionSchema.parse(await request.json())));
