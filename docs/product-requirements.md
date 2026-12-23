# Product requirements (short)

Titan Brief helps an organisation's leaders and staff see what needs attention, agree who will do what, and check that it was done.

This document describes what has been built. It is not a test record. For rules see [roles-matrix.md](roles-matrix.md).

## Two ways to run it

- **Browser mode:** one person, no sign-in, data kept in the browser.
- **Shared mode:** many people, sign-in, data in PostgreSQL. Most modules below need shared mode.

## Users

| User | What they mainly do |
| --- | --- |
| Executives and board | Read the Command Centre and briefs, decide, approve |
| Department heads and managers | Assign work, follow up, report |
| Employees | Receive commitments, hand them in, send updates and requests |
| Administrators | Invite people, set roles, departments and reminder rules |
| Auditors | Read records and the audit log |
| Consultants and partners | See only what they are given |
| Client users | Read published client packs for their contract |

## What each module does

| Module | Purpose |
| --- | --- |
| Command Centre | What needs my attention, key counts, linked warnings, enterprise health |
| Daily Brief | A daily summary page |
| Automatic briefs | Scheduled briefs built for each reader |
| Ask Titan | Questions answered from records the person can open |
| Inbox and Messages | Notifications, conversations, announcements |
| Actions & Decisions, Commitments | Agree work, accept it, hand it in, verify it |
| Requests and approvals | Forms and automatic workflows with approval steps and delegation |
| Meetings | Agendas, notes, minutes, actions, decisions |
| Updates | Regular reports from people, and who has not sent one |
| Issues | Problems with an owner, a deadline, escalation and a check; confidential reports |
| Trackers | Tables that replace spreadsheets, with charts, imports and sharing |
| Strategy | Objectives down to milestones, risks and benefits, with reviews |
| KPIs and scorecards | Defined measures, figures, confirmation, weighted scores |
| Forecasts and scenarios | Straight-line forecasts and what-if models |
| Contracts and Client reports | Obligations, delivery, money, renewals, packs for clients |
| Knowledge | Documents with approval, versions and read confirmation |
| Connections | Data fetched from an address, or sent to Titan |
| Departments, Projects, Commercial, Finance, Operations | Views of the original records |
| Administration | Members, departments, roles, settings, reminders, audit log |

## Non-goals

- Titan is not an accounting, payroll or HR system.
- It has no ready-made connectors for named products. There is a general JSON or CSV connection.
- AI does not decide, approve or change records.
- It does not send chat messages to outside services.
- Plans, licences and billing are not built.

## Status by phase

| Phase | Content | Status |
| --- | --- | --- |
| 1 | Accounts, organisations, roles, audit | Built |
| 2 | Communication and accountability | Built |
| 3 | Trackers and business performance | Built |
| 4 | Workflows, meetings, strategy, documents | Built |
| 5 | Intelligence, briefs, scenarios, connections | Built |
| 6 | Plans and licences, load and security testing | Postponed by the owner |

"Built" means the code is there. There has been no load test, no independent security review and no certification. Open points are in [backlog.md](backlog.md).
