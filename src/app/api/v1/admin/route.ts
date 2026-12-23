import { getAdmin } from "@/server/admin";
import { actorRoute } from "@/server/http";

export const GET = actorRoute((_request, db, actor) => getAdmin(db, actor));
