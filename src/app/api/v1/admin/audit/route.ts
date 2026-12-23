import { z } from "zod";
import { listAudit } from "@/server/admin";
import { actorRoute } from "@/server/http";

const query = z.object({ before: z.coerce.number().int().positive().optional(), kind: z.string().max(60).optional() });
export const GET = actorRoute((request, db, actor) => listAudit(db, actor, query.parse(Object.fromEntries(new URL(request.url).searchParams))));
