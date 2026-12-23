import { getAuth } from "@/server/auth";
import { databaseConfigured, getDb } from "@/server/db";
import { errorResponse } from "@/server/http";

async function handler(request: Request) {
  if (!databaseConfigured()) return Response.json({ error: "Shared mode is not configured." }, { status: 404 });
  try {
    return await getAuth(await getDb()).handler(request);
  } catch (error) {
    return errorResponse(error);
  }
}
export { handler as GET, handler as POST };
