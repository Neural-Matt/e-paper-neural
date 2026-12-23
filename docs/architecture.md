# Architecture

## Two modes
| | Browser mode | Shared mode |
|---|---|---|
| Turned on by | default | `DATABASE_URL` |
| Sign-in | none | required |
| Data | this browser's localStorage | PostgreSQL |
| Reminders | only while a tab is open | background worker |

`src/state/workspace-gate.tsx` asks `/api/v1/workspace` which mode applies. Both modes feed the same screens through `useDemoStore`.

## Request path (shared mode)
Route handler → `route` / `actorRoute` in `src/server/http.ts` (same-origin check, session, membership) → `src/server/records.ts` (role and record scope) → `withTenant` (restricted database role plus row-level security).

Isolation is enforced twice: in application code and by PostgreSQL. A query that forgets its filter still returns only one organisation's rows.

## Records
The 12 existing record types are stored as JSON in one `record` table with owner, department and version columns. This kept every current screen working. Types that need their own rules, such as commitments, get dedicated tables from Phase 2.

Browsers send one edit at a time and refresh every 20 seconds and on focus. Edits carry a version, so a change based on an old copy is refused.

## Background work
A scheduler calls `GET /api/cron/tick`. Each run creates due reminders and sends queued email. Unique keys prevent duplicates, and failed email is retried up to 5 times with growing delays.

`vercel.json` schedules one run a day at 05:00 UTC because Vercel's free plan allows no more. For more frequent reminders and retries, call the same address every 15 minutes from any scheduler, with the header `Authorization: Bearer <CRON_SECRET>`.
