import { z } from "zod";
import { deleteUnit, saveUnit, unitTypes } from "@/server/admin";
import { actorRoute } from "@/server/http";

const id = z.string().min(1).max(100);
const body = z.object({ id: id.optional(), name: z.string().trim().min(1, "Enter a name.").max(100), type: z.enum(unitTypes), parentId: id, headId: id.nullable().optional() });
export const PUT = actorRoute(async (request, db, actor) => saveUnit(db, actor, body.parse(await request.json())));
export const DELETE = actorRoute(async (request, db, actor) => deleteUnit(db, actor, z.object({ id }).parse(await request.json()).id));
