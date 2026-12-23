import { z } from "zod";
import { currentUser, limit, route } from "@/server/http";
import { acceptInvitation } from "@/server/onboarding";

/** Joins another organisation with the account that is already signed in. */
export const POST = route(async (request, db) => {
  const user = await currentUser(request, db);
  await limit(db, `accept:${user.id}`, 10, 600);
  const { token } = z.object({ token: z.string().min(20).max(200) }).parse(await request.json());
  return acceptInvitation(db, token, { userId: user.id, email: user.email });
});
