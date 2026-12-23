import { commitmentHistory } from "@/server/commitments";
import { actorRoute } from "@/server/http";

export const GET = actorRoute(async (request, db, actor) => ({ events: await commitmentHistory(db, actor, new URL(request.url).searchParams.get("id") ?? "") }));
