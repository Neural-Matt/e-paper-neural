# Status and backlog

Status words: **tested** (automated or browser test exists), **partial**, **planned**.

## Phase 1: Enterprise foundation
| Item | Status | Notes |
|---|---|---|
| Shared database, migrations | tested | |
| Accounts, two-step verification | tested | Password-reset email untested with a real provider |
| Multi-tenancy and isolation (Scenario G) | tested | UI, API, direct ids, forged cookies. AI answers use only records already sent to that member |
| Roles and record scope | tested | 14 default roles, editable in Administration. `data.export` is not enforced yet |
| Organisation hierarchy, managers, members | tested | Managed in Administration |
| Audit trail | tested | Written by database trigger, read in Administration |
| Background jobs (Scenario I) | tested | Email tested against a stand-in, not a live provider |
| Persistent notifications | tested | Bell inbox |
| Browser data migration | tested | |
| Automated backups, recovery (Scenario K) | planned | Needs the hosted database |
| Attachments, monitoring | planned | Need storage and monitoring accounts |

## Known limitations
- Saving an edit form replaces the whole record. If the page refreshed while the form was open, a colleague's change can be overwritten.
- Department access matches department names. Renaming a unit in Administration updates its records, but text typed differently on a record will not match.
- Reminders skip weekends but not public holidays.
- Trend charts stay empty in shared mode until history is recorded.
- "Confidence" percentages are fixed per rule, not calculated.
- "Mark refreshed" on data sources changes the label without fetching data.
- An employee's health score covers only the records they can see.
- Two people in one organisation cannot share a display name.
- Not load tested. No independent security review.

## Next
1. **Finish Phase 1:** backups and recovery test on the hosted database, attachments, monitoring.
2. **Phase 2, in dependency order:** commitments with acknowledgement and deadline history; configurable escalation (Scenario A); issues and flags with SLAs (Scenarios C, J); inbox and workspace; messaging and message-to-commitment (Scenario B); check-ins (Scenario D).
3. **Phase 3:** Tracker Studio and Excel import (Scenario E), KPI library, contracts.
4. **Phase 4:** workflows, approvals, delegation (Scenario H), meetings, strategy, knowledge.
5. **Phase 5:** permission-aware AI over all modules (Scenario F), scheduled briefs, forecasting, connectors.

**Postponed by the owner (2026-12-23):** Phase 6 (plans and licences, load and security testing).

**Hosting:** a single Linode server (Ubuntu 24.04, app and database together), set up after Phases 2 to 5. Phase 1 backups and the recovery test are part of that work.
