import { createHash, timingSafeEqual } from "node:crypto";
import { databaseConfigured, getDb } from "@/server/db";
import { errorResponse } from "@/server/http";
import { tick } from "@/server/worker";

export const maxDuration = 60;
const hash = (value: string) => createHash("sha256").update(value).digest();

/** Called by a scheduler with "Authorization: Bearer CRON_SECRET". Vercel Cron sends this header itself. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16 || !timingSafeEqual(hash(request.headers.get("authorization") ?? ""), hash(`Bearer ${secret}`))) {
    return Response.json({ ok: false, error: "Not authorised." }, { status: 401 });
  }
  if (!databaseConfigured()) return Response.json({ ok: true, skipped: "Shared mode is not configured." });
  try {
    return Response.json({ ok: true, ...(await tick(await getDb())) });
  } catch (error) {
    return errorResponse(error);
  }
}
