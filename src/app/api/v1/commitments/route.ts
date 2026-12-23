import { actionSchema, actOnCommitment, createCommitments, createSchema, listCommitments } from "@/server/commitments";
import { actorRoute } from "@/server/http";

export const GET = actorRoute(async (_request, db, actor) => ({ commitments: await listCommitments(db, actor) }));
export const POST = actorRoute(async (request, db, actor) => createCommitments(db, actor, createSchema.parse(await request.json())));
export const PATCH = actorRoute(async (request, db, actor) => actOnCommitment(db, actor, actionSchema.parse(await request.json())));
