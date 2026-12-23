import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { twoFactor } from "better-auth/plugins";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import type { Database } from "./db";
import * as schema from "./db/auth-schema";
import { sendEmail } from "./email";

/** Accounts are only created through onboarding (setup code) or an invitation, never by calling the auth API directly. */
const accountCreation = new AsyncLocalStorage<boolean>();
export const allowAccountCreation = <T>(fn: () => Promise<T>) => accountCreation.run(true, fn);

function secret() {
  const value = process.env.BETTER_AUTH_SECRET;
  if (value && value.length >= 32) return value;
  if (process.env.NODE_ENV === "production") throw new Error("BETTER_AUTH_SECRET must be set to at least 32 characters.");
  return "local-development-only-secret-not-for-production";
}

function build(db: Database) {
  const client = db.raw.kind === "pg" ? drizzlePg(db.raw.pool, { schema }) : drizzlePglite(db.raw.client, { schema });
  return betterAuth({
    appName: "Titan Brief",
    secret: secret(),
    baseURL: process.env.APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000"),
    database: drizzleAdapter(client, { provider: "pg", schema }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendEmail({ to: user.email, subject: "Reset your Titan Brief password", text: `Open this link to choose a new password:\n${url}\n\nIf you did not ask for this, ignore this email.` });
      },
    },
    session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
    rateLimit: { enabled: process.env.NODE_ENV !== "test", storage: "database", window: 60, max: 100 },
    databaseHooks: { user: { create: { before: async () => (accountCreation.getStore() ? undefined : false) } } },
    plugins: [twoFactor({ issuer: "Titan Brief" })],
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof build>;
const instances = new WeakMap<Database, Auth>();
export function getAuth(db: Database): Auth {
  let auth = instances.get(db);
  if (!auth) instances.set(db, (auth = build(db)));
  return auth;
}
