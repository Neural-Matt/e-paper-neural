# Status, limits and backlog

Status words: **tested** (an automated test or browser test exists and passes), **built** (works, but not covered by a test here), **partial**, **planned**.
Nothing here is called production-ready yet: it has not run on the real server with real users, and nobody outside the project has reviewed its security.

## Phase 1: Foundation
| Item | Status | Notes |
|---|---|---|
| Accounts, two-step verification, sign-in limits | tested | Password-reset email not tried with a live provider |
| Separate organisations (Scenario G) | tested | Screens, API, direct addresses, search, Ask Titan |
| Roles, record access, export permission | tested | Exports are recorded in the audit log. Someone who can see a record can still copy it by hand |
| Audit trail, administration | tested | |
| Background work (Scenario I) | tested | |
| Backups, recovery (Scenario K), health check | tested | Rehearsed on a clean Ubuntu 24.04 on 23 December 2026: setup, HTTPS, backup, loss of the whole database, recovery in seconds with a very small database, update, and undoing a broken update. The undo step was corrected and retested on the same machine. Not yet tried on the Linode, with a public certificate, or with outside copies of backups |

## Phase 2: Communication and accountability
| Item | Status |
|---|---|
| Commitments, acknowledgement, deadline requests, evidence | tested |
| Reminders and escalation (Scenario A) | tested |
| Messages, message to commitment (Scenario B), announcements | tested |
| Issues with deadlines (C), confidential reports (J) | tested |
| Updates and consolidated reports (D) | tested |

## Phase 3: Performance
| Item | Status |
|---|---|
| Trackers, Excel import, dashboards (E) | tested |
| KPI library, scorecards, contracts, client reports | tested |
| Command Centre cockpit, department dashboards | tested |

## Phase 4: Execution
| Item | Status |
|---|---|
| Workflows, approvals, delegation (H) | tested |
| Meetings, strategy, knowledge, search | tested |
| Files | server tested; uploading through the screen not tested in a browser |

## Phase 5: Intelligence
| Item | Status | Notes |
|---|---|---|
| Linked warnings across departments (F) | tested | Fixed rules, not AI |
| Ask Titan with sources | tested | The AI part was tested with a stand-in, not a live provider |
| Automatic briefs, sharing, comparison | tested | |
| Trends and scenarios | tested | |
| Data connections: JSON or CSV over HTTPS, webhooks | tested | No live outside system tried |
| Ready-made connectors (Google, Microsoft, Sage, Salesforce, Ameyo and others) | planned | Each needs the owner's account with that provider |

## Phase 6
Postponed by the owner on 23 December 2026: plans and licences, load testing, outside security testing.

## Known limits
**Access and privacy**
- Department access follows department names. Spelling and old names are corrected on saving. A name Titan does not know is listed under Administration, Departments, and hidden from department heads until someone links it.
- Super Administrators see ordinary business data. Use the IT Administrator role for people who only run accounts.
- An IT Administrator could still invite a made-up person into an ordinary role. Super Administrators are told each time.
- Nothing can stop a photo, a screenshot or copied text. Printing needs the export permission, is logged, and carries the person's name.
- "See every request" is a permission of its own, given to Super Administrators and CEOs at the start. Others see their own requests and those of workflows they own.
- Two people in one organisation cannot share a display name.
- Uploaded files are not scanned for viruses.
- The older AI brief and quick capture send the AI provider a summary of the records the person can see. Ask Titan sends only what matches the question.

**Workflows and delegation**
- Delegation covers workflow approvals. It does not cover commitment reviews or decision records.
- Escalating a late approval tells someone. It does not pass on the authority to approve.
- An automatic workflow starts once for each row.

**Data**
- Editing one of the older forms saves the whole record. If a colleague changed it while the form was open, Titan refuses or replaces depending on the screen; check important edits.
- Charts of past months on the older pages stay empty in a shared workspace.
- "Mark refreshed" on the old Data page changes only a label. Connections cannot be marked by hand.
- Text inside PDF and Word files is not searched. Files can be up to 10 MB.
- Trackers have no recurring submissions of their own. Updates cover part of that need.

**Intelligence**
- Forecasts are straight-line trends from at least 6 figures. They know nothing of plans or events.
- A linked warning shows things that happen together. It does not prove that one causes another.
- Titan checks that an AI answer's sources exist and that its figures appear in them. It cannot check the reasoning.

**Communication**
- New messages appear within seconds, not instantly. Search opens the conversation, not the message.
- No Teams, Slack, WhatsApp or phone notifications. Email needs a provider.
- Non-critical reminders wait until morning, but there is no evening cut-off.

**Scale**
- Not load tested. One small server has no spare: if it is down, Titan is down.

## Next
1. Put it on the Linode, with the owner's domain. Try real email.
2. Invite a small pilot group and fix what they find.
3. Build the first ready-made connector that the pilot actually needs.
4. An outside security review before wide use.
