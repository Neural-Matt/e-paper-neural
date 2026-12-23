import "server-only";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { databaseConfigured, getDb } from "./db";
import { currentActor, limit } from "./http";
import { Actor, AppError, requireCapability } from "./tenancy";

/**
 * Guards the AI and email routes. With a database, callers must be signed-in members.
 * Without one there is no way to tell callers apart, so server-held keys stay off unless explicitly allowed.
 */
export async function guard(request: Request, use: "ai" | "email"): Promise<{ actor: Actor | null; serverKeys: boolean }> {
  if (!databaseConfigured()) return { actor: null, serverKeys: process.env.NODE_ENV !== "production" || process.env.TITAN_ALLOW_ANONYMOUS_KEYS === "true" };
  const db = await getDb();
  const actor = await currentActor(request, db);
  if (request.method === "GET") return { actor, serverKeys: true };
  if (use === "ai") requireCapability(actor, "ai.use");
  await limit(db, `${use}:${actor.membershipId}`, use === "ai" ? 30 : 10, 60);
  return { actor, serverKeys: true };
}

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 128], ["::1", 128], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) blocked.addSubnet(net, bits, "ipv6");

export function isPrivateAddress(ip: string) {
  const mapped = ip.toLowerCase().startsWith("::ffff:") ? ip.slice(7) : ip;
  const family = isIP(mapped);
  return family === 0 || blocked.check(mapped, family === 4 ? "ipv4" : "ipv6");
}

/** Stops a user-supplied AI address from being used to reach internal services. Local models stay available in development. */
export async function assertPublicUrl(value: string) {
  if (process.env.NODE_ENV !== "production" || process.env.AI_ALLOW_PRIVATE_HOSTS === "true") return;
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== "https:") throw new AppError(400, "The AI address must start with https://.");
  const addresses = await lookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true }).catch(() => []);
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new AppError(400, "That AI address cannot be used.");
}
