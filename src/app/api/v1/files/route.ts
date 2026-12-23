import { z } from "zod";
import { actorRoute, limit } from "@/server/http";
import { addFile, listFiles, MAX_FILE, readFileFor, removeFile } from "@/server/knowledge";
import { AppError } from "@/server/tenancy";

const target = z.object({ collection: z.string().min(1).max(50), id: z.string().min(1).max(200) });
export const GET = actorRoute(async (request, db, actor) => {
  const q = new URL(request.url).searchParams, file = q.get("file");
  if (!file) { const t = target.parse(Object.fromEntries(q)); return { files: await listFiles(db, actor, t.collection, t.id) }; }
  const f = await readFileFor(db, actor, file);
  // Always a download, never shown inside Titan, so an uploaded file can never run as a page.
  return new Response(new Uint8Array(f.content), { headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store", "Content-Security-Policy": "sandbox" } });
});
export const POST = actorRoute(async (request, db, actor) => {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_FILE + 100_000) throw new AppError(400, "Files can be up to 10 MB.");
  await limit(db, `file:${actor.membershipId}`, 60, 600);
  const form = await request.formData(), file = form.get("file");
  if (!(file instanceof File)) throw new AppError(400, "Choose a file.");
  if (file.size > MAX_FILE) throw new AppError(400, "Files can be up to 10 MB.");
  return addFile(db, actor, target.parse({ collection: form.get("collection"), id: form.get("id") }), { name: file.name, content: Buffer.from(await file.arrayBuffer()) });
});
export const DELETE = actorRoute(async (request, db, actor) => removeFile(db, actor, z.object({ id: z.string().min(1).max(100) }).parse(await request.json()).id));
