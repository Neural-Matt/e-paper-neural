import { receive } from "@/server/connect";
import { databaseConfigured, getDb } from "@/server/db";
import { errorResponse, limit } from "@/server/http";
import { AppError } from "@/server/tenancy";

/** Called by other systems with "Authorization: Bearer <token>". It uses no cookies, so the same-site check does not apply. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!databaseConfigured()) throw new AppError(404, "Shared mode is not configured.", "no_database");
    const { id } = await params, db = await getDb(), token = /^Bearer (\S{20,200})$/.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!token) throw new AppError(401, "Not authorised.", "unauthenticated");
    if (Number(request.headers.get("content-length") ?? 0) > 10 * 1024 * 1024) throw new AppError(400, "Send up to 10 MB at a time.");
    await limit(db, `hook:${id.slice(0, 100)}`, 120, 60);
    const run = await receive(db, id, token, await request.text());
    return Response.json({ ok: run.status !== "failed", ...run }, { status: run.status === "failed" ? 400 : 200 });
  } catch (error) {
    return errorResponse(error);
  }
}
