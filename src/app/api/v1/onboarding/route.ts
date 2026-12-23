import { z } from "zod";
import { limit, route } from "@/server/http";
import { acceptInvitation, createOrganisation } from "@/server/onboarding";

const password = z.string().min(12, "Use at least 12 characters for your password.").max(128);
const body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("create"), setupCode: z.string().max(200), organisation: z.string().trim().min(1).max(200), name: z.string().trim().min(1).max(100), email: z.email(), password, requireMfa: z.boolean().default(true) }),
  z.object({ kind: z.literal("accept"), token: z.string().min(20).max(200), password }),
]);

export const POST = route(async (request, db) => {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  await limit(db, `onboarding:${ip}`, 10, 600);
  const input = body.parse(await request.json());
  return input.kind === "create" ? createOrganisation(db, input) : acceptInvitation(db, input.token, input);
});
