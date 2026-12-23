# Architecture

## Two modes
| | Browser mode | Shared mode |
|---|---|---|
| Turned on by | default | `DATABASE_URL` |
| Sign-in | none | required |
| Data | this browser's localStorage | PostgreSQL |
| Reminders | only while a tab is open | background worker |

`src/state/workspace-gate.tsx` asks `/api/v1/workspace` which mode applies. Most screens are fed through `useDemoStore` in both modes. The shared-only screens call their own `/api/v1` routes and say so in browser mode.

## Request path (shared mode)
Route handler → `route` / `actorRoute` in `src/server/http.ts` (same-origin check, session, membership) → a server module (role, scope and item rules) → `withTenant` (restricted database role plus row-level security).

Isolation between organisations is enforced twice: in application code and by PostgreSQL. A query that forgets its filter still returns only one organisation's rows. Rules inside an organisation, such as who may see a meeting, are enforced in application code.

## Records
The 12 original record types are stored as JSON in one `record` table with owner, department and version columns. Types that need their own rules have their own tables. See [database.md](database.md).

Browsers send one edit at a time and refresh every 20 seconds and on focus. Edits carry a version, so a change based on an old copy is refused.

## Server modules (`src/server`)

| Module | Job |
| --- | --- |
| `records.ts` | The original record types |
| `commitments.ts`, `flags.ts` | Commitments and issues |
| `messages.ts`, `announcements.ts`, `updates.ts` | Communication |
| `trackers.ts`, `kpis.ts`, `contracts.ts` | Trackers, KPIs and scorecards, contracts and client packs |
| `flow.ts` | Workflows, approvals and delegation |
| `meetings.ts`, `strategy.ts`, `knowledge.ts` | Meetings, strategy, documents, files and search |
| `intelligence.ts`, `briefs.ts`, `scenarios.ts`, `connect.ts` | Facts, insights, Ask Titan, briefs, scenarios, data connections |
| `notify.ts`, `worker.ts` | Notifications and background work |

## Background work

A scheduler calls `GET /api/cron/tick`. One run has a budget of 40 seconds. For each organisation, in this order:

1. Fetch from due data connections (up to 5 per run).
2. Create repeating commitments, send due announcements and announcement reminders.
3. Open update periods, check KPIs, run automatic workflows and remind approvers.
4. Once the earliest send time has passed: contracts, meetings, strategy and documents.
5. Commitment and task reminders, issue checks, then daily summaries.
6. Build due briefs.

A failure in one organisation does not stop the others. A failure part-way through one organisation skips its remaining steps for that run.

After all organisations, queued email is sent if a provider is set, and then the heartbeat is written. Unique keys prevent duplicate notifications. An email is tried 5 times in total, with delays of 2, 4, 8 and 16 minutes.

### How often it runs

| Setup | Schedule |
| --- | --- |
| Vercel (`vercel.json`) | Once a day at 05:00 UTC |
| Linode (`deploy/systemd/titan-tick.timer`) | Every 5 minutes |

With a daily run, reminders, escalations, automatic workflows, connections, briefs and email retries all wait for it. Any scheduler may call the same address with the header `Authorization: Bearer <CRON_SECRET>`.

### Heartbeat

Each finished run writes one row in `heartbeat`. `GET /api/health` reports `ok` when that row is under 45 minutes old, and returns 503 otherwise. A daily scheduler will therefore show `late` for most of the day.

## Intelligence and Ask Titan

`intelligence.ts` gathers facts from the records the person can open. Fixed rules group them by what they need, and find linked warnings across areas. Forecasts are calculated in `src/lib/forecast`, without AI.

Ask Titan adds tracker summaries and matching document sections. If an AI provider is connected, it words the answer, and the server checks the sources and figures. Otherwise, or if a check fails, fixed rules write it. See [ai.md](ai.md).

## Files

Files are stored in PostgreSQL, in the `file` table, with their size and SHA-256. Each is at most 10 MB. The total per organisation is `TITAN_STORAGE_MB` (default 2,048 MB). Deleting marks the row; it does not erase the content. Access follows the item the file is attached to. Database backups therefore include the files.

## Connection keys

The access key for a fetched connection is encrypted with AES-256-GCM before it is stored. The key is derived from `TITAN_ENCRYPTION_KEY`, or `BETTER_AUTH_SECRET` if that is not set, and must be at least 32 characters. Changing it means entering each access key again. Incoming (webhook) tokens are stored only as hashes.
