import { bigint, boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Maps the auth library's field names to the tables created in db/migrations/0001_foundation.sql. */
const ts = (name: string) => timestamp(name, { withTimezone: true });

export const user = pgTable("auth_user", {
  id: text("id").primaryKey(), name: text("name").notNull(), email: text("email").notNull(),
  emailVerified: boolean("email_verified").notNull(), image: text("image"), twoFactorEnabled: boolean("two_factor_enabled"),
  createdAt: ts("created_at").notNull(), updatedAt: ts("updated_at").notNull(),
});
export const session = pgTable("auth_session", {
  id: text("id").primaryKey(), expiresAt: ts("expires_at").notNull(), token: text("token").notNull(),
  createdAt: ts("created_at").notNull(), updatedAt: ts("updated_at").notNull(),
  ipAddress: text("ip_address"), userAgent: text("user_agent"), userId: text("user_id").notNull(),
});
export const account = pgTable("auth_account", {
  id: text("id").primaryKey(), accountId: text("account_id").notNull(), providerId: text("provider_id").notNull(), userId: text("user_id").notNull(),
  accessToken: text("access_token"), refreshToken: text("refresh_token"), idToken: text("id_token"),
  accessTokenExpiresAt: ts("access_token_expires_at"), refreshTokenExpiresAt: ts("refresh_token_expires_at"),
  scope: text("scope"), password: text("password"), createdAt: ts("created_at").notNull(), updatedAt: ts("updated_at").notNull(),
});
export const verification = pgTable("auth_verification", {
  id: text("id").primaryKey(), identifier: text("identifier").notNull(), value: text("value").notNull(), expiresAt: ts("expires_at").notNull(),
  createdAt: ts("created_at").notNull(), updatedAt: ts("updated_at").notNull(),
});
export const twoFactor = pgTable("auth_two_factor", {
  id: text("id").primaryKey(), secret: text("secret").notNull(), backupCodes: text("backup_codes").notNull(), userId: text("user_id").notNull(),
  verified: boolean("verified"), failedVerificationCount: integer("failed_verification_count"), lockedUntil: ts("locked_until"),
});
export const rateLimit = pgTable("auth_rate_limit", {
  id: text("id").primaryKey(), key: text("key").notNull(), count: integer("count").notNull(), lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});
