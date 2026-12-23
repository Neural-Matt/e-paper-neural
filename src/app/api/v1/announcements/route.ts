import { announceSchema, listAnnouncements, markAnnouncement, publishAnnouncement, receiptSchema } from "@/server/announcements";
import { actorRoute } from "@/server/http";

export const GET = actorRoute(async (_request, db, actor) => ({ announcements: await listAnnouncements(db, actor) }));
export const POST = actorRoute(async (request, db, actor) => publishAnnouncement(db, actor, announceSchema.parse(await request.json())));
export const PATCH = actorRoute(async (request, db, actor) => markAnnouncement(db, actor, receiptSchema.parse(await request.json())));
