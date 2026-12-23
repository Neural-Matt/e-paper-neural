import { z } from "zod";
import { listWorkflows, saveWorkflow, workflowSchema } from "@/server/flow";
import { actorRoute } from "@/server/http";

export const GET = actorRoute(async (_request, db, actor) => ({ workflows: await listWorkflows(db, actor) }));
/** `preview` saves nothing. It says how many rows an automatic workflow would start on now. */
export const POST = actorRoute(async (request, db, actor) => {
  const { workflow, preview } = z.object({ workflow: workflowSchema, preview: z.boolean().default(false) }).parse(await request.json());
  return saveWorkflow(db, actor, workflow, preview);
});
