import { z } from "zod";
import { emailProvider, sendEmail } from "@/server/email";
import { actorRoute, limit } from "@/server/http";
import { invite } from "@/server/onboarding";

const body = z.object({ email: z.email(), name: z.string().trim().min(1).max(100), role: z.string().max(50), orgUnitId: z.string().max(100).optional() });

export const POST = actorRoute(async (request, db, actor) => {
  const input = body.parse(await request.json());
  await limit(db, `invite:${actor.tenantId}`, 100, 3600);
  const { id, token } = await invite(db, actor, input);
  const origin = process.env.APP_URL || new URL(request.url).origin;
  const link = `${origin}/join#${token}`;
  let emailed = false;
  if (emailProvider()) {
    emailed = await sendEmail({ to: input.email, subject: `${actor.name} invited you to Titan Brief`, text: `Hi ${input.name},\n\nOpen this link within 7 days to set your password and join:\n${link}` }).then(() => true, () => false);
  }
  // The link is returned so an administrator can pass it on when email is off or fails.
  return { id, link, emailed };
});
