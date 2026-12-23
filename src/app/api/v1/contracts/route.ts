import { contractSchema, listContracts, saveContract } from "@/server/contracts";
import { actorRoute } from "@/server/http";

export const GET = actorRoute(async (_request, db, actor) => ({ contracts: await listContracts(db, actor) }));
export const POST = actorRoute(async (request, db, actor) => saveContract(db, actor, contractSchema.parse(await request.json())));
