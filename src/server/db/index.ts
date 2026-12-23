import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";

/** Minimal surface shared by hosted Postgres (pg) and in-process Postgres (PGlite, development and tests). */
export interface Tx {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface Database extends Tx {
  /** Runs a script that may contain several statements. */
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: Tx & { exec(sql: string): Promise<void> }) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  raw: { kind: "pg"; pool: Pool } | { kind: "pglite"; client: PGlite };
}

export function fromPool(pool: Pool): Database {
  return {
    raw: { kind: "pg", pool },
    query: async <T>(sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as T[],
    exec: async (sql) => void (await pool.query(sql)),
    close: () => pool.end(),
    async transaction(fn) {
      const client = await pool.connect();
      let broken: Error | undefined;
      try {
        await client.query("begin");
        const result = await fn({
          query: async <T>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows as T[],
          exec: async (sql) => void (await client.query(sql)),
        });
        await client.query("commit");
        return result;
      } catch (error) {
        // A connection that cannot roll back may still carry a tenant context, so it is discarded.
        await client.query("rollback").catch((e: Error) => (broken = e));
        throw error;
      } finally {
        client.release(broken);
      }
    },
  };
}

export function fromPglite(client: PGlite): Database {
  return {
    raw: { kind: "pglite", client },
    query: async <T>(sql: string, params: unknown[] = []) => (await client.query<T>(sql, params)).rows,
    exec: async (sql) => void (await client.exec(sql)),
    close: () => client.close(),
    transaction: (fn) =>
      client.transaction((tx) =>
        fn({
          query: async <T>(sql: string, params: unknown[] = []) => (await tx.query<T>(sql, params)).rows,
          exec: async (sql) => void (await tx.exec(sql)),
        }),
      ),
  };
}

/** Shared mode is on when a database is configured. Otherwise Titan keeps its original single-browser mode. */
export function databaseConfigured() {
  return Boolean(process.env.DATABASE_URL) || (process.env.NODE_ENV !== "production" && process.env.TITAN_LOCAL_DB === "true");
}

// Survives hot reloads in development, which would otherwise open the same files twice.
const globalStore = globalThis as typeof globalThis & { __titanDb?: Promise<Database> };

export function getDb(): Promise<Database> {
  globalStore.__titanDb ??= open().catch((error) => {
    globalStore.__titanDb = undefined;
    throw error;
  });
  return globalStore.__titanDb;
}

async function open(): Promise<Database> {
  if (process.env.DATABASE_URL) {
    return fromPool(new Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DATABASE_POOL_MAX ?? 5) }));
  }
  if (!databaseConfigured()) throw new Error("No database configured. Set DATABASE_URL.");
  const { PGlite } = await import("@electric-sql/pglite");
  const { migrate } = await import("./migrate");
  const dir = process.env.TITAN_LOCAL_DB_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "pglite");
  mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
  const db = fromPglite(await PGlite.create(dir));
  await migrate(db);
  return db;
}
