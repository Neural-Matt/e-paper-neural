import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { TestProject } from "vitest/node";
import { fromPglite } from "@/server/db";
import { migrate } from "@/server/db/migrate";

/** Applies every migration once. Each test file then starts from its own private copy. */
export default async function setup(project: TestProject) {
  const dir = await mkdtemp(path.join(tmpdir(), "titan-test-"));
  const client = await PGlite.create();
  await migrate(fromPglite(client));
  const file = path.join(dir, "migrated.tar");
  await writeFile(file, Buffer.from(await (await client.dumpDataDir("none")).arrayBuffer()));
  await client.close();
  project.provide("snapshot", file);
  return () => rm(dir, { recursive: true, force: true });
}

declare module "vitest" {
  interface ProvidedContext { snapshot: string }
}
