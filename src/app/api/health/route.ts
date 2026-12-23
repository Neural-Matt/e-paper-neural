import { databaseConfigured, getDb } from "@/server/db";

export const dynamic = "force-dynamic";
/** For uptime monitors. Says whether the database answers and the scheduler has run lately, and nothing else. */
export async function GET() {
  if (!databaseConfigured()) return Response.json({ ok: true, mode: "browser" });
  try {
    const [beat] = await (await getDb()).query<{ minutes: number }>("select extract(epoch from now() - at)::float8 / 60 as minutes from heartbeat where name = 'tick'");
    const scheduler = beat ? (beat.minutes < 45 ? "ok" : "late") : "never run";
    return Response.json({ ok: scheduler === "ok", database: "ok", scheduler }, { status: scheduler === "ok" ? 200 : 503 });
  } catch (error) {
    console.error("[titan] health check failed", error);
    return Response.json({ ok: false, database: "failed" }, { status: 503 });
  }
}
