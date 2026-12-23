import { z } from "zod";
import { databaseConfigured, getDb } from "@/server/db";
import { currentActor, currentUser, errorResponse, route, TENANT_COOKIE } from "@/server/http";
import { listTenants, resolveActor } from "@/server/tenancy";

/** Tells the browser which mode it is in and who is signed in. */
export async function GET(request: Request) {
  if (!databaseConfigured()) return Response.json({ ok: true, mode: "browser" });
  try {
    const db = await getDb();
    const user = await currentUser(request, db);
    const actor = await currentActor(request, db);
    const tenants = await listTenants(db, user.id);
    return Response.json(
      {
        ok: true, mode: "shared", tenants, tenant: tenants.find((t) => t.id === actor.tenantId),
        user: { name: actor.name, email: user.email, twoFactorEnabled: Boolean(user.twoFactorEnabled) },
        member: { id: actor.membershipId, role: actor.roleKey, permissions: actor.permissions, departments: actor.departments },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

/** Switches the active organisation. */
export const POST = route(async (request, db) => {
  const { tenantId } = z.object({ tenantId: z.string().min(1).max(100) }).parse(await request.json());
  const actor = await resolveActor(db, await currentUser(request, db), tenantId);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return Response.json({ ok: true }, { headers: { "Set-Cookie": `${TENANT_COOKIE}=${encodeURIComponent(actor.tenantId)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}` } });
});
