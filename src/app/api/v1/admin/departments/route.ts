import { z } from "zod";
import { linkDepartment, unlinkDepartment } from "@/server/admin";
import { actorRoute } from "@/server/http";

const id = z.string().min(1).max(100);
/** Links a name found on records, such as "Ops", to a department. */
export const POST = actorRoute(async (request, db, actor) => linkDepartment(db, actor, z.object({ name: z.string().trim().min(1).max(200), unitId: id }).parse(await request.json())));
export const DELETE = actorRoute(async (request, db, actor) => unlinkDepartment(db, actor, z.object({ id }).parse(await request.json()).id));
