# Phase reports, 23 December 2026

Branch `feat/enterprise-foundation`, 18 commits ahead of the live site when this was written. **Tested** means a test exists and passed. Nothing is called production-ready: no real users, no outside security review, no load test.

## True of every phase
- **Existing features kept:** without a database Titan still works as before, in one browser. A browser check of that version passed on 23 December (8 checks, no page errors). No user data was deleted.
- **Files:** 301 added and 32 changed across all phases, none deleted.
- **Database:** 10 migrations. They add tables and columns, and remove none. None has been applied to a live database.
- **Automated tests:** 173 passed, 0 failed, 1 skipped (`network.test.ts`, which needs its own database server). The counts under each phase are from before the access changes.
- **Browser tests:** repeated later on 23 December after the access changes described at the end. All passed.
- **Simulated in tests:** AI answers, outside systems and email providers are stand-ins. No live one has been used.

## Phase 1: Foundation
- **Implemented and tested:** accounts, two-step verification, separate organisations, roles, record access, audit log, administration, background work, export permission, health check, backup and recovery. Scenarios G, I and K.
- **Files:** `src/server` (auth, tenancy, permissions, records, admin, worker), `src/app/administration`, `src/app/(account)`, `deploy`.
- **Database:** 0001, 0002, 0009.
- **Tests:** 76 automated passed, 1 skipped. The older Phase 1 browser tests were not repeated after later phases.
- **Server rehearsal:** on a clean Ubuntu 24.04 with real PostgreSQL 16, every step passed except the last, undoing a broken update. The old version came back, but the script did not wait for it. That was fixed and the step passed when repeated on the same machine. The whole rehearsal has not yet passed in one uninterrupted run.
- **Security:** separation is enforced in code and by the database. Backups kept on the server are not encrypted.
- **Needed from outside:** domain, Linode, email provider.
- **Limits:** one server with no spare. Up to 6 hours of work could be lost between backups.

## Phase 2: Communication and accountability
- **Implemented and tested:** commitments, reminders, escalation, issues, confidential reports, messages, announcements, updates and combined reports. Scenarios A, B, C, D and J.
- **Files:** `src/server` (commitments, flags, messages, announcements, updates, policy, notify), with screens for commitments, workspace, issues, inbox, messages and updates.
- **Database:** 0003, 0004.
- **Tests:** 31 automated passed. Browser 25 of 25.
- **Security:** confidential reports stay out of dashboards, search, digests and AI. Emails hide details.
- **Needed from outside:** email provider.
- **Limits:** messages arrive within seconds, not instantly. No Teams, Slack, WhatsApp or phone notifications.

## Phase 3: Performance
- **Implemented and tested:** trackers, Excel import, KPI library, scorecards, contracts, client reports, Command Centre, department pages. Scenario E.
- **Files:** `src/server` (trackers, kpis, contracts), with screens for trackers, KPIs, contracts, client reports and departments.
- **Database:** 0005.
- **Tests:** 19 automated passed. Browser 20 of 20.
- **Security:** a tracker is private until shared. Clients see only what was shared with them.
- **Needed from outside:** nothing.
- **Limits:** older pages show no past months in shared mode.
- **Partial:** trackers have no recurring submissions of their own.

## Phase 4: Execution
- **Implemented and tested:** workflows, approvals, delegation, meetings, strategy, knowledge library, search. Scenario H.
- **Files:** `src/server` (flow, meetings, strategy, knowledge), with screens for approvals, meetings, strategy and knowledge.
- **Database:** 0006, 0007.
- **Tests:** 18 automated passed. Browser 27 of 27.
- **Partial:** file upload is tested on the server but not through the screen.
- **Security:** nobody approves their own request or passes on more authority than they hold. Only people who work on a record can add files to it.
- **Needed from outside:** nothing.
- **Limits:** delegation covers workflow approvals only. Files are not scanned for viruses.

## Phase 5: Intelligence
- **Implemented and tested:** linked warnings, Ask Titan, automatic briefs, trends, scenarios, data connections (JSON or CSV over HTTPS, and webhooks). Scenario F.
- **Files:** `src/server` (intelligence, briefs, connect), `src/lib/forecast.ts`, with screens for Ask Titan, briefs, forecasts and connections.
- **Database:** 0008.
- **Tests:** 19 automated passed. Browser 22 of 22.
- **Security:** AI sees only what the reader may see. It gets no message text, confidential issues or confidential documents through Ask Titan. The older AI brief sends a summary of records the person can see.
- **Needed from outside:** an AI key, which is optional. Titan answers by fixed rules without one.
- **Limits:** forecasts are straight-line trends from at least 6 figures.
- **Planned:** ready-made connectors for named products.

## Access changes after the reports
- **Departments:** any spelling, and any linked short or old name, is filed under the real department. Unknown names are listed for an administrator.
- **IT Administrator:** a new role that manages people, sees no business data and gives out ordinary roles only.
- **Requests:** building workflows no longer shows everyone's requests.
- **Printing:** needs the export permission, is logged, and carries the person's name.
- **Two-step sign-in:** ticked for new organisations. An administrator can reset it for someone who lost their phone.
- **Database:** 0010. **Tests:** 10 new automated and 11 new browser checks, all passed.

## Phase 6
Postponed by the owner. Not started.

## Recommended next
1. Put it on the Linode with a domain, then try real email and an outside copy of a backup.
2. Run a small pilot.
3. Repeat the full server rehearsal in one run, with migration 0010, before the first release.

The remaining work and all known limits are in [backlog.md](backlog.md).
