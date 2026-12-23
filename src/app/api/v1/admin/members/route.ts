import { z } from "zod";
import { updateMember } from "@/server/admin";
import { actorRoute } from "@/server/http";

const id = z.string().min(1).max(100);
const body = z.object({ id, role: z.string().max(50).optional(), orgUnitId: id.nullable().optional(), managerId: id.nullable().optional(), jobTitle: z.string().trim().max(100).optional(), status: z.enum(["active", "suspended", "removed"]).optional() });
export const PATCH = actorRoute(async (request, db, actor) => updateMember(db, actor, body.parse(await request.json())));
