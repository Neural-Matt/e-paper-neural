import { z } from "zod";
import { actorRoute } from "@/server/http";
import { archiveTracker, createTracker, listTrackers, readTracker, trackerSchema, updateTracker } from "@/server/trackers";

const id = z.string().min(1).max(100);
const changeSchema = z.union([z.object({ id, archived: z.boolean() }), z.object({ id, version: z.number().int(), tracker: trackerSchema })]);
export const GET = actorRoute(async (request, db, actor) => {
  const open = new URL(request.url).searchParams.get("id");
  return open ? readTracker(db, actor, open) : { trackers: await listTrackers(db, actor) };
});
export const POST = actorRoute(async (request, db, actor) => {
  const { tracker, rows } = z.object({ tracker: trackerSchema, rows: z.array(z.record(z.string(), z.unknown())).max(20_000).default([]) }).parse(await request.json());
  return createTracker(db, actor, tracker, rows);
});
export const PATCH = actorRoute(async (request, db, actor) => {
  const change = changeSchema.parse(await request.json());
  return "tracker" in change ? updateTracker(db, actor, change.id, change.tracker, change.version) : archiveTracker(db, actor, change.id, change.archived);
});
