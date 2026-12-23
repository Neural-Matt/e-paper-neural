// Applies pending migrations to DATABASE_URL. Run before deploying a new version: npm run db:migrate
import { Pool } from "pg";
import { fromPool } from "../src/server/db/index.ts";
import { migrate } from "../src/server/db/migrate.ts";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const db = fromPool(new Pool({ connectionString: process.env.DATABASE_URL, max: 1 }));
try {
  const applied = await migrate(db);
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Nothing to apply.");
} finally {
  await db.close();
}
