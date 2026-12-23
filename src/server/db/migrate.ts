import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Database } from "./index";

/** Applies pending SQL files in order, each in its own transaction. Refuses to run if an applied file was edited. */
export async function migrate(db: Database, dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "db", "migrations")): Promise<string[]> {
  await db.exec("create table if not exists schema_migration (name text primary key, checksum text not null, applied_at timestamptz not null default now())");
  const files = (await readdir(/*turbopackIgnore: true*/ dir)).filter((f) => f.endsWith(".sql")).sort();
  const ran: string[] = [];
  for (const name of files) {
    const sql = (await readFile(/*turbopackIgnore: true*/ path.join(dir, name), "utf8")).replace(/\r\n/g, "\n");
    const checksum = createHash("sha256").update(sql).digest("hex");
    await db.transaction(async (tx) => {
      // Two deployments starting together must not apply the same file twice.
      await tx.query("select pg_advisory_xact_lock(727401)");
      const [applied] = await tx.query<{ checksum: string }>("select checksum from schema_migration where name = $1", [name]);
      if (applied) {
        if (applied.checksum !== checksum) throw new Error(`Migration ${name} was changed after it was applied. Add a new migration instead.`);
        return;
      }
      await tx.exec(sql);
      await tx.query("insert into schema_migration(name, checksum) values ($1, $2)", [name, checksum]);
      ran.push(name);
    });
  }
  return ran;
}
