import { z } from "zod";
import { deleteRole, permissionSchema, saveRole } from "@/server/admin";
import { actorRoute } from "@/server/http";

const key = z.string().min(1).max(50);
const body = z.object({ key: key.optional(), name: z.string().trim().min(1, "Enter a name.").max(100), permissions: permissionSchema });
export const PUT = actorRoute(async (request, db, actor) => saveRole(db, actor, body.parse(await request.json())));
export const DELETE = actorRoute(async (request, db, actor) => deleteRole(db, actor, z.object({ key }).parse(await request.json()).key));
