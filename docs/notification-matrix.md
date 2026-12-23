# Notification matrix

This document lists every notification kind the server creates, and what decides who gets it, whether it is emailed, whether it is critical and how repeats are prevented.

It describes the code in `src/server/` as at the time of writing. The sources are `commitments.ts`, `worker.ts`, `announcements.ts`, `messages.ts`, `flags.ts`, `updates.ts`, `flow.ts`, `kpis.ts`, `contracts.ts`, `meetings.ts`, `strategy.ts`, `knowledge.ts`, `briefs.ts`, `connect.ts` and `notify.ts`. The overdue, escalation and issue timing rules are in [escalation.md](escalation.md).

## How a notification is recorded and emailed

`notify()` in `src/server/notify.ts` does three things.

1. **Records the notification.** It inserts a row into `notification` for the recipient. Nothing is inserted if the recipient's membership is not active.
2. **Prevents repeats.** The insert uses `on conflict (tenant_id, membership_id, dedupe_key) do nothing`. If the key already exists, nothing is created and the function returns `false`. Keys are described in the last section.
3. **Queues an email**, only when all of these hold:
   - the note does not set `email: false`, and
   - either the note is `critical`, or the member's email preference is not `off`.

A critical note is therefore emailed even when the member has turned email off. A note with `email: false` is never emailed, even if it is critical. No current note sets both.

Preferences are stored per member in `member_state` (key `notify`). The `email` and `digest` values are set through `/api/v1/preferences`. The default for both is `on`.

Queued emails are sent by `tick()` in `worker.ts` (see [escalation.md](escalation.md#how-the-background-run-works)).

### What the email contains

`deliver()` in `worker.ts` builds the email.

- **Generic text** is used unless the notification is a digest, or the organisation has set `emailDetails` (default `false`) and the notification is not `private`. The generic text is "Something in Titan needs your attention." The subject is `<organisation>: <reference> needs your attention`, or `<organisation>: something needs your attention` when there is no reference.
- **Details** (title and body) are shown only when the rule above allows them. Digests always show their counts.
- **Facts** are always included when present: Reference, Status, Priority, Due and What to do. These come from the notification's `meta`, so they appear even when details are hidden.
- The link goes to `APP_URL` plus the notification's `link`.

Emails are sent only when `SMTP_URL` or `RESEND_API_KEY` is set. Without a provider, jobs stay queued and no retries are used up.

### Email column values used below

| Value | Meaning |
| --- | --- |
| Yes | Emailed unless the member has turned email off. |
| Yes, always | Emailed even if email is off, because the note is critical. |
| No | Never emailed (`email: false`). |

## Commitments and tasks

These come from the reminder scan in `worker.ts` (`scanTenant`) and from actions on commitments in `commitments.ts`.

### Reminders and escalation (scan)

Reminders and overdue stages are sent only when the local time is at or after `sendFrom` (default 06:00), except where the table says otherwise. The stages and their timing are in [escalation.md](escalation.md#commitment-reminders-and-overdue-escalation).

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `due_N` (default `due_3`, `due_1`) | tasks | The due date is N calendar days away. N is the smallest value in `remindDaysBefore` that covers the days left. | Owner | `due_1` yes. Other values, such as `due_3`, no. | No | Key `<collection>:<item>:<due date>:due_N` |
| `due_0` | tasks | Due today, and the due time (if set) has not yet passed. | Owner | Yes | No | Same pattern, stage `due_0` |
| `overdue_N` (defaults 1, 3, 5) | tasks | At least N working days after the due date. Working days are counted with `workdays` and `holidays`. | Owner gets "Overdue". The people listed for that stage get "<owner> is overdue" with "escalated to you". | Yes | Yes, if the item's priority is Critical | Same pattern, stage `overdue_N`. Each person gets at most one note per pass. |
| `overdue_0` | tasks | Missed, but no configured overdue stage has been reached yet. Examples: the due time passed earlier today, or the due date passed on a non-working day. | Owner | Yes | Yes, if Critical | Stage `overdue_0` |
| `critical_missed` | tasks | A Critical-priority item is missed. This applies at any hour, including outside working hours. | Owner, manager (or the assigner if there is no manager), executive contact, and the item's `escalate_to` | Yes, always | Yes | Stage `critical_missed` |
| `review_waiting` | approvals | Work has been handed in and has waited at least 24 hours for review. Sent only when awake. | Reviewer: the approver for `pending_approval`, or the assigner for `pending_review` | Yes | No | `review:<item>:<submitted time>` |
| `ack_reminder` | tasks | The owner has not confirmed a commitment for `ackHours` (default 24). Sent only when awake. | Owner, if active | Yes | No | `ack:<item>:<assigned time>` |
| `digest` | system | Once per working day at `digestTime` (default 07:00). Sent only if the member has something to report. | Each active member, unless their digest is off | Yes. Shows counts only. | No | `digest:<date>` |

### Actions on commitments (`commitments.ts`)

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `assigned` | tasks | A commitment is created for someone else, or reassigned to someone else, and the new owner must confirm. Not sent for imports. | New owner | Yes | Yes, if Critical | `assign:<item>:<time>`. Each assignment gets a new key. |
| `assigned` (repeating) | tasks | A repeating commitment creates its next occurrence (`createRecurring`). | Owner | No | No | `assign:<new item id>` |
| `reassigned` | tasks | An item is given to someone else. | Previous owner, if not the actor | Yes | No | `unassign:<item>:<time>` |
| `declined` | tasks | The owner declines. | Assigner | Yes | No | `declined:<item>:<time>` |
| `blocked` | tasks | Status set to Blocked, by the progress action or by saving the record. | Assigner, owner, owner's manager, and owners of the commitments it depends on. Not the actor. | Yes | Yes, if Critical | `blocked:<item>:<time>` |
| `at_risk` | tasks | Progress action sets the state to at risk. Saving the record does not send this. | Assigner, owner, owner's manager. Not the actor. | Yes | Yes, if Critical | `at_risk:<item>:<time>` |
| `pending_review` | approvals | Owner hands work in, and the assigner must review it. | Assigner | Yes | No | `finish:<item>:<time>` |
| `pending_approval` | approvals | Owner hands work in, and an approver is set. | Approver | Yes | No | `finish:<item>:<time>` |
| `verified` | tasks | Work is verified and closed by someone other than the owner. | Owner | No | No | `finish:<item>:<time>` |
| `returned` | tasks | The reviewer sends work back. | Owner | Yes | No | `returned:<item>:<time>` |
| `reopened` | tasks | Someone reopens a finished item. | Owner | Yes | No | `reopened:<item>:<time>` |
| `cancelled` | tasks | The assigner cancels the item. | Owner | Yes | No | `cancelled:<item>:<time>` |
| `deadline_requested` | tasks | The owner asks to move an agreed deadline. | Assigner | Yes | No | `deadline_requested:<item>:<time>` |
| `deadline` | tasks | The assigner moves the deadline (action `deadline` or `defer`). | Owner | Yes | No | `deadline:<item>:<time>` |

Notes on the action rows:

- No notification is sent when the actor is the recipient.
- `escalated` in the scan is written to the item's history, not sent as a notification.

## Announcements (`announcements.ts`)

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `announcement` | messages | The announcement's publish time is reached. This is immediate when no time was set. Runs on publish and on every tick. | Audience: everyone with `people` read `all`, or, when a department is set, members of that unit and below | Yes, if the announcement must be acknowledged. Yes, always, if kind is `Emergency`. No otherwise. | Yes, if kind is `Emergency` | `announce:<announcement id>` |
| `announcement_reminder` | messages | A mandatory announcement has not been confirmed 24 hours after publishing. Sent only when awake. | Audience members who have not confirmed | Yes | No | `announce-remind:<announcement id>` |

## Messages (`messages.ts`)

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `mention` | mentions | A message mentions someone who can read the conversation. In a record discussion, only people who can read that record. In an issue discussion, only the reporter, owner or escalation contact, and never a person named in a confidential report. | Mentioned person | Yes | No | `mention:<message id>` |
| `message` | messages | A new message in a direct or group conversation. | Other members, except anyone mentioned in that message | No | No | `msg:<conversation>:<last read id>`. One note per unread run. |
| `conversation_added` | messages | Someone adds a member to a conversation. | Added member | No | No | `join:<conversation>:<time>` |
| `decision_requested` | decisions | A message is converted into a decision owned by someone else. | Decision owner | Yes | No | `decision:<decision id>` |

For issue discussions, the notification has no body and is `private`, so the email is generic.

## Issues (`flags.ts`, `worker.ts`)

Each issue notification has `critical` set when the issue's severity is P1. Those are always emailed. Other issue notifications are emailed unless email is off. A `private` (confidential) issue never shows its title in the email or the notification body.

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `flag_raised` | flags | An issue is raised. Headings are "Issue raised" for the owner, "Critical issue" or "Issue has no owner" for the escalation contact. | Owner, if any. Escalation contact only when the issue is P1 or has no owner. | Yes, always if P1. Otherwise yes. | P1 only | `flag:<issue>:raised` |
| `flag_acknowledged` | flags | The owner acknowledges the issue. | Reporter | Yes | P1 only | Unique per action (timestamp) |
| `flag_assigned` | flags | The issue is assigned to someone. | New owner | Yes | P1 only | Unique per action |
| `flag_severity` | flags | Severity changes. Critical is judged on the new severity. | Owner | Yes | P1 only | Unique per action |
| `flag_resolved` | flags | The issue is marked resolved. | Reporter and escalation contact | Yes | P1 only | Unique per action |
| `flag_closed` | flags | The issue is closed, or the risk is accepted (both use this kind). | Owner and reporter | Yes | P1 only | Unique per action |
| `flag_returned` | flags | Someone sends a resolved issue back. | Owner | Yes | P1 only | Unique per action |
| `flag_reopened` | flags | A closed or accepted issue is reopened. | Owner and escalation contact | Yes | P1 only | Unique per action |
| `flag_near` | flags | 75% of the time between raising and the resolve deadline has passed, and the issue is not resolved. Sent when awake, or at any hour for P1. | Owner | Yes | P1 only | `flag:<issue>:near:<resolve deadline>` |
| `flag_ack_breach` | flags | Status is still raised and the acknowledge deadline has passed. | Owner, and escalation contact unless named in the report | Yes | P1 only | Stamp includes the deadline and owner, so it is sent once per owner and deadline |
| `flag_resolve_breach` | flags | The resolve deadline has passed and the issue is not resolved, closed or accepted. | Owner, and escalation contact unless named in the report | Yes | P1 only | Stamp includes the deadline and owner |

Issue notifications are never sent to a person named in a confidential report.

## Departmental updates (`updates.ts`)

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `update_requested` | updates | A report period opens (`openDays` before its due date). Sent only when awake. Two notes can be sent: one when it opens, one on the due day. | Person who must submit | Only on the due day. Otherwise no. | No | `update:<entry>:open`, or `update:<entry>:today` |
| `update_missing` | updates | The report is not submitted after its due time. Sent only when awake. | Person who must submit: yes. Their manager, or head, or executive contact: no email. | Yes for the submitter. No for the manager. | No | `update:<entry>:missing` |
| `update_off_track` | updates | A report is submitted with status `off_track`. | Line manager | Yes | No | `update:<entry>:off` |

## Contracts and client reports (`contracts.ts`)

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `contract` | tasks | 30 days before the notice deadline, until the end date, a renewal decision is due. Or an obligation is due within 7 days and not done. Sent only when awake. | Contract owner | Yes | No | `contract:<contract>:notice:<end date>` or `contract:<contract>:obligation:<obligation>:<due>` |
| `client_pack` | updates | A client pack is published. | Portal members named on the contract | Yes | No | `pack:<pack id>` |

## KPIs (`kpis.ts`)

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `kpi_red` | system | A stored figure is rated red. Sent when the figure changes. Tracker-sourced figures are not limited to awake hours. | KPI owner and their manager | Yes | No | `kpi:<kpi>:<period>:red` |
| `kpi_missing` | system | No figure for the last full period. For daily KPIs that is the previous day. Other frequencies have a two-day grace. Sent only when awake. | KPI owner | Yes, except daily KPIs, which are not emailed | No | `kpi:<kpi>:<period>:missing` |

## Approvals and workflows (`flow.ts`)

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `approval_request` | approvals | An approval step opens. Also checked on every tick for each pending approval. | Approver. Anyone with a live delegation from the approver also receives a note. | Yes | No | `approval:<approval>` or `approval:<approval>:<delegation>` |
| `approval_late` | approvals | The approval's due time has passed and it is still pending. Sent only when awake. | Approver | Yes | No | `approval:<approval>:late` |
| `approval_late` (escalated) | approvals | The approval is still pending after the late note. Sent once, to the step's escalation person, or the approver's manager, or the executive contact. The title begins "Escalated:". | Escalation person | Yes | No | `approval:<approval>:escalated` |
| `request_approved`, `request_done`, `request_rejected`, `request_returned` | approvals | A request run ends. | Requester | Yes | No | `run:<run>:<round>:<status>` |
| `workflow_problem` | approvals | A run halts because a step cannot be done, or an automatic workflow cannot run. | Workflow owner | Yes | No | `run:<run>:<round>:<step>:problem`, or `workflow:<workflow>:<version>:blocked` |
| `workflow_note` | approvals | A notify step runs. | People in the step | Yes | No | `run:<run>:<round>:<step>` |
| `delegation` | approvals | A delegation is created. | Delegate | Yes | No | `delegation:<delegation>` |

A workflow commitment step creates a commitment through `createIn`. That produces an `assigned` notification, listed under commitments.

## Meetings (`meetings.ts`)

Meeting notices are emailed unless email is off. None is critical.

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `meeting` | updates | A meeting is arranged or changed (invitation) | Attendees, not the organiser | Yes | No | `meeting:<id>:invite` |
| `meeting` | updates | The meeting time moves | Attendees | Yes | No | `meeting:<id>:moved:<time>` |
| `meeting` | updates | The meeting is cancelled | Attendees | Yes | No | `meeting:<id>:cancelled` |
| `meeting` | decisions | A recorded decision has someone to carry it out | That person | Yes | No | `meeting:<id>:decision:<start of text>` |
| `meeting` | updates | Minutes are sent for approval | Approver | Yes | No | `meeting:<id>:minutes:<version>` |
| `meeting` | updates | Minutes are approved | Attendees | Yes | No | `meeting:<id>:approved` |
| `meeting` | updates | Minutes are returned | Organiser | Yes | No | `meeting:<id>:returned:<version>` |
| `meeting_soon` | updates | The meeting starts within 24 hours. Sent only when awake. | Attendees who have not declined | Yes | No | `meeting:<id>:soon:<start>` |
| `minutes_due` | tasks | An approver is set, minutes are still a draft, and the meeting started over a day and under 30 days ago. Sent only when awake. | Organiser | Yes | No | `meeting:<id>:minutes_due` |

Actions assigned in a meeting create commitments, so they send `assigned`. Repeating meetings create their next one only when awake.

## Strategy (`strategy.ts`)

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `strategy_review` | tasks | The review date has arrived and the item is not achieved or stopped. Sent only when awake. | Item owner | Yes | No | `strategy:<id>:<review date>` |

## Documents (`knowledge.ts`)

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `document` | updates | A version is sent for approval | Approver | Yes | No | Per version and time |
| `document` | updates | Changes are needed | Owner | Yes | No | Per version and time |
| `document` | updates | A version is approved | Owner | Yes | No | `approved:<version>` |
| `document` | updates | Readers must confirm they have read it | Readers, not the owner | Yes | No | `read:<version>` |
| `document_due` | tasks | Review is due (from 14 days before). Sent only when awake. | Owner | Yes | No | Per document and date |
| `document_due` | tasks | The document expires soon (from 30 days before) or has expired. Sent only when awake. | Owner | Yes | No | Per document and date |
| `document_due` | tasks | Still not confirmed 3 days after approval. Sent only when awake. | Readers who have not confirmed | Yes | No | `remind:<version>` |

## Briefs (`briefs.ts`)

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `brief` | updates | An edition is built ("Your brief is ready") | The reader | Yes | No | `brief:<edition>` |
| `brief_shared` | updates | A reader shares an edition | People it is shared with | Yes | No | `brief:<id>:shared` |

## Connections (`connect.ts`)

| Kind | Category | Trigger | Recipients | Emailed | Critical | Duplicate prevention |
| --- | --- | --- | --- | --- | --- | --- |
| `connection_failed` | system | A connection fails for the third time in a row | Connection owner | Yes | No | `connector:<id>:<date>` |

Adding or removing a file does not send a notification.

## Duplicate prevention

Each notification has a `dedupe_key`. The database rejects a second insert with the same key for the same member. Keys fall into three groups.

| Group | Examples | Effect |
| --- | --- | --- |
| Stage or deadline keys | `overdue_3` on an item and its due date; `ack` on the assigned time | Each person gets each stage once per item and deadline. Changing the deadline creates new keys. |
| Period keys | `digest:<date>`, `kpi:<kpi>:<period>:missing`, `update:<entry>:open` | Once per day, period or entry. |
| Action keys using a timestamp | Most `tell`-style notes on commitments and issues, `assigned`, `pending_review`, `blocked`, `conversation_added` | A new key for every action, so repeats are not suppressed. |

Each queued email has the key `email:<notification id>` in the `job` table, so it is queued once. Sending uses the job id as the idempotency key. Failed sends are retried with a delay of 2, 4, 8 and then 16 minutes. The fifth failure is final. That is five attempts in total.
