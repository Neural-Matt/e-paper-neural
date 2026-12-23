import { Pool } from "pg";
import { expect, it } from "vitest";
import { fromPool } from "@/server/db";
import { listRecords, saveRecord } from "@/server/records";
import { withTenant } from "@/server/tenancy";
import { tick } from "@/server/worker";
import { company } from "./helpers";

// Runs only against a disposable, migrated database: TEST_DATABASE_URL=... npm test
const url = process.env.TEST_DATABASE_URL;

it.skipIf(!url)("works through the network driver, with isolation intact on a reused connection", async () => {
  const db = fromPool(new Pool({ connectionString: url, max: 1 }));
  try {
    const run = Date.now().toString(36);
    const a = await company(db, "A", `a-${run}`), b = await company(db, "B", `b-${run}`);
    const today = new Date().toISOString().slice(0, 10);
    expect((await saveRecord(db, a, "actions", { id: "n1", title: "Net", owner: a.name, dueDate: today, tags: ["x"] })).data.tags).toEqual(["x"]);
    expect(await listRecords(db, b)).toEqual([]);
    await expect(withTenant(db, a, (tx) => tx.query("select * from auth_user"))).rejects.toThrow(/permission denied/);
    // The failed transaction must not leave its role or tenant on the connection.
    expect(await db.query("select coalesce(current_setting('app.tenant_id', true), '') as tenant, current_user = session_user as reset")).toEqual([{ tenant: "", reset: true }]);
    expect((await tick(db)).errors).toBe(0);
    expect(await withTenant(db, a, (tx) => tx.query("select kind from notification"))).toHaveLength(1);
  } finally {
    await db.close();
  }
});
