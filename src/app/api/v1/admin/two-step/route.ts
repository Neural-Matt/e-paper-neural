import { z } from "zod";
import { resetTwoStep } from "@/server/admin";
import { actorRoute } from "@/server/http";

export const DELETE = actorRoute(async (request, db, actor) => resetTwoStep(db, actor, z.object({ id: z.string().min(1).max(100) }).parse(await request.json()).id));
