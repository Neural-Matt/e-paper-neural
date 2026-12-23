import { z } from "zod";
import { actorRoute } from "@/server/http";
import { clientPacks } from "@/server/contracts";
import { can } from "@/server/permissions";
import { AppError, withTenant } from "@/server/tenancy";
import { openTracker } from "@/server/trackers";

const input = z.object({ name: z.string().trim().min(1).max(200), rows: z.number().int().min(0), trackerId: z.string().min(1).max(100).optional(), clientReport: z.string().min(1).max(100).optional() });
/** Asked before a file is made in the browser. Checks the permission and records the download in the audit log. */
export const POST = actorRoute(async (request, db, actor) => {
  const { name, rows, trackerId, clientReport } = input.parse(await request.json());
  // A report shared with a client is theirs to keep.
  const theirs = clientReport ? ((await clientPacks(db, actor)) as Array<{ id: string }>).some((p) => p.id === clientReport) : false;
  return withTenant(db, actor, async (tx) => {
    // Whoever manages a tracker may always export it.
    if (trackerId) await openTracker(tx, actor, trackerId, can(actor.permissions, "data.export") ? "view" : "manage");
    else if (!theirs && !can(actor.permissions, "data.export")) throw new AppError(403, "Your role does not include exporting data.", "forbidden");
    await tx.query("insert into data_export(tenant_id, member_id, name, row_count) values ($1, $2, $3, $4)", [actor.tenantId, actor.membershipId, name, rows]);
    return {};
  });
});
