import { z } from "zod";
import { updateTenant } from "@/server/admin";
import { actorRoute, currentUser } from "@/server/http";

const body = z.object({ name: z.string().trim().min(1, "Enter a name.").max(100), currency: z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code, such as ZMW."), timezone: z.string().max(60), requireMfa: z.boolean(), emailDetails: z.boolean() });
export const PATCH = actorRoute(async (request, db, actor) => updateTenant(db, actor, body.parse(await request.json()), Boolean((await currentUser(request, db)).twoFactorEnabled)));
