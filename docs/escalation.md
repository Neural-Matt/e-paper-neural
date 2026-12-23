# Escalation, reminders and deadlines

This document describes how reminders, overdue escalation, issue deadlines, routing, quiet hours and holidays work, and which settings change each one. The defaults shown are the values in `policySchema` in `src/server/policy.ts`, used when the organisation has not changed them.

Sources: `src/server/worker.ts`, `src/server/policy.ts`, `src/server/flags.ts`, `src/server/commitments.ts`, `src/server/updates.ts`, `src/server/flow.ts`, `src/server/notify.ts`, `src/app/api/cron/tick/route.ts`, `vercel.json`. The list of notification kinds is in [notification-matrix.md](notification-matrix.md).

## Settings

The organisation's policy is stored in `tenant.settings.policy`. It is read with `getPolicy()` and changed through `GET` and `PUT /api/v1/admin/policy`, which need `tenant.manage`.

If the stored policy fails validation, `getPolicy()` silently uses the defaults below. No error is shown.

| Setting | Default | Allowed values | Used for |
| --- | --- | --- | --- |
| `workdays` | `[1, 2, 3, 4, 5]` (Mon to Fri) | Day numbers 0 (Sunday) to 6, at least one | Working-day counts, business-hour deadlines, digest days |
| `workStart` | `08:00` | HH:MM | Business-hour deadlines (issues P2 to P4, approvals) |
| `workEnd` | `17:00` | HH:MM, must be after `workStart` | Same as `workStart` |
| `holidays` | `[]` | Up to 400 dates, `YYYY-MM-DD` | Treated as non-working days |
| `sendFrom` | `06:00` | HH:MM | Earliest local time for non-critical reminders and escalation |
| `digest` | `true` | boolean | Whether the daily digest is sent |
| `digestTime` | `07:00` | HH:MM | Local time the digest is sent |
| `ackHours` | `24` | 1 to 720 | Hours before an unconfirmed commitment is chased |
| `remindDaysBefore` | `[3, 1]` | Up to 5 values, 1 to 60 days | Days before a due date that trigger a reminder |
| `overdue` | see below | Up to 6 stages, each 1 to 60 working days | Overdue stages and who is told |
| `executiveId` | `null` | An active member | Executive contact for escalation and digest |
| `issueOwnerId` | `null` | An active member | Fallback owner for issues |
| `confidentialOwnerId` | `null` | An active member | First choice to handle confidential reports |
| `sla` | see the issue table | Per severity: `ack` 5 to 100000 minutes, `resolve` 5 to 500000 minutes, `clock` boolean | Issue deadlines |

Default `overdue` stages:

| Working days late | Also told |
| --- | --- |
| 1 | owner, manager |
| 3 | owner, department head |
| 5 | owner, executive |

Other settings that matter here:

| Setting | Where | Default | Effect |
| --- | --- | --- | --- |
| Time zone | `tenant.timezone` | `Africa/Lusaka` for new organisations (`createTenant`) | All local times, dates and day counts |
| Email on or off | member preference, `member_state` key `notify` | `on` | Routine emails. Critical emails are sent anyway. |
| Digest on or off | same | `on` | Whether that member gets the digest |
| Email details | `tenant.settings.emailDetails` | `false` | Whether email shows titles and bodies |
| Scheduler | `vercel.json` | `0 5 * * *` (once a day, 05:00 UTC) | How often `tick` runs |
| `CRON_SECRET` | environment | not set | Required to call `/api/cron/tick` |
| `SMTP_URL` or `RESEND_API_KEY` | environment | not set | Without one, no email is sent |

## How the background run works

1. A scheduler calls `GET /api/cron/tick` with `Authorization: Bearer <CRON_SECRET>`. The secret must be at least 16 characters. Vercel Cron sends this header itself.
2. `tick()` runs for each organisation in turn. Each organisation's failure is logged and does not stop the others.
3. For each organisation, it works out the local date and time in the organisation's time zone.
4. It then does the work in this order: create repeating commitments, publish due announcements, send acknowledgement reminders, departmental update requests and reminders, KPI checks, workflow runs and approval chasing, contract reminders, then commitment reminders, issue checks and the digest.
5. After all organisations are processed, queued emails are sent for up to 40 seconds.

Every reminder has a unique key, so repeated or overlapping runs do not send duplicates. See [notification-matrix.md](notification-matrix.md#duplicate-prevention).

**Timing depends on how often `tick` runs.** The shipped `vercel.json` runs it once a day at 05:00 UTC, which is 07:00 in `Africa/Lusaka`. Time-of-day rules, such as a Critical deadline at 20:00 or an issue's acknowledge deadline, are checked only when `tick` runs. With a daily run, those alerts arrive at the next run, not at the time they fall due. `docs/architecture.md` says a 15-minute schedule is needed for more frequent reminders.

## Quiet hours

There is one quiet-hours setting: `sendFrom` (default `06:00`).

- Before `sendFrom`, the scan treats the time as "not awake".
- While not awake, these are held for a later run: due and overdue reminders for commitments (apart from critical missed items), acknowledgement and review reminders, update requests and reminders, KPI reminders, contract reminders, approval late notes, and non-P1 issue checks.
- **Not held:** `critical_missed` for Critical commitments, P1 issue checks (near deadline and breaches), announcements, and the digest. The digest runs at `digestTime` whatever `sendFrom` is.

There is **no evening cut-off**. `awake` is true for every local time at or after `sendFrom`, including late at night. Non-critical reminders are sent at night if their run happens then.

## Holidays and working days

A working day is a day in `workdays` that is not in `holidays`.

| Where | Uses working days? |
| --- | --- |
| Overdue stages (`overdue_N`) | Yes. N counts working days after the due date. |
| Business-hour deadlines (issues P2 to P4, approval deadlines) | Yes. Time counts only within `workStart` to `workEnd` on working days. |
| Digest | Only sent on working days. |
| Daily departmental updates | Yes, the next due date skips non-working days. |
| Due reminders (`due_N`, `due_0`) | No. These count calendar days. |
| `ackHours` and review reminders | No. These count elapsed hours. |
| `critical_missed` | No. It is sent on the day, at any hour. |

## Commitment reminders and overdue escalation

Each open commitment or task is checked on every run. An item is skipped when its status is `Completed`, its state is `draft`, or it is waiting for review.

### Step by step

1. **Waiting for review.** If work was handed in and has waited at least 24 hours, and it is awake, the reviewer gets `review_waiting`. Items waiting for review are not chased for their deadline.
2. **Waiting for confirmation.** If the owner is active and has not confirmed, and `ackHours` have passed since the assignment, and it is awake, the owner gets `ack_reminder`.
3. **No usable due date.** If the item has no valid due date, nothing else happens.
4. **Work out where the item stands.**
   - `left` is the number of calendar days from today to the due date.
   - `pastTime` is true when the due date is today and its due time (if set) has passed.
   - `late` is true when the due date is before today, or `pastTime` is true.
5. **Choose stages.**
   - **Still to come** (`left > 0`): pick the smallest value in `remindDaysBefore` that is at least `left`, and send `due_<value>` to the owner. Example with defaults: 3 days before sends `due_3`, and 2 days before also sends `due_3`, because the same stage applies. Only one stage is sent.
   - **Due today, time not yet passed:** send `due_0` to the owner.
   - **Missed** (`left < 0`, or `pastTime`): count working days late. Every `overdue` stage with at least that many working days is reached. Stages are processed from the most serious down.
   - If the item is **Critical**, `critical_missed` is also reached.
   - If **no stage is reached** (for example, the due time passed earlier today, or the due date passed on a non-working day), the owner gets `overdue_0`.
6. **Send to recipients.** Each stage has a list of recipients (see below). A person who is already reached in this run is skipped, so each person gets at most one note per run, from the most serious stage.
7. **Stop early if not awake.** Before `sendFrom`, only `critical_missed` is sent. Everything else waits for a later run.
8. **Log escalations.** Each note sent to someone other than the owner is written to the item's history as `escalated`, with the stage and recipient.

### Who is told at each stage

| Recipient | Who it is |
| --- | --- |
| `owner` | The person responsible, if active. Gets the stage's own message ("Overdue: …", "Due today: …"). |
| `manager` | The owner's manager. If there is no manager, the person who assigned the item, unless that is the owner. |
| `department_head` | The first head found walking up from the owner's unit. A unit's head is its `head_id`, or else an active member with role `head_of_department` in that unit. The owner is never their own head. |
| `executive` | `executiveId` from the policy. For an overdue stage that lists `executive`, and for `critical_missed`, the item's `escalate_to` is also told. |

Messages to anyone other than the owner read "<owner> is overdue: …" and say the item has been escalated to them.

### Timeline with the default settings

This is what the defaults produce for one commitment due on a Friday, with no due time and a daily run after `sendFrom`. Working days are Monday to Friday, with no holidays.

| When | Stage | Who | Email |
| --- | --- | --- | --- |
| Tuesday to Wednesday | `due_3` | Owner | No |
| Thursday | `due_1` | Owner | Yes |
| Friday | `due_0` | Owner | Yes |
| Saturday | `overdue_0` (no working day has passed) | Owner | Yes |
| Monday (one working day late) | `overdue_1` | Owner, manager | Yes |
| Wednesday (three working days late) | `overdue_3` | Owner, department head | Yes |
| Friday of the following week (five working days late) | `overdue_5` | Owner, executive, and `escalate_to` | Yes |

If no run happens on a given day, the stage is sent on the next run that reaches it. Each stage is sent once per item and due date.

### Critical items

A Critical-priority item that is missed sends `critical_missed` at once, at any hour and on any day, to the owner, manager and executive contact, and to `escalate_to`. Its note is critical, so it is emailed even if the person has turned email off. The timing rule in the previous section applies: this needs a run after the moment the item is missed.

### Digest

Once per working day, at or after `digestTime`, every active member with something to report gets a digest. It lists counts only: overdue commitments, items due today or in the next week, confirmations needed, reviews waiting, open issues they own, their team's overdue work. Members who can read all work and hold `decisions.decide`, and the executive contact, also get organisation-wide counts of overdue commitments and of open P1 and P2 issues. Confidential issues are left out of the organisation-wide issue count, but an owner's own open issues are counted in their digest, confidential or not. Members who have turned the digest off get nothing.

## Issue deadlines (P1 to P4)

When an issue is raised, two deadlines are stored: an acknowledge deadline and a resolve deadline. They are worked out from the severity's `sla` setting, using the policy at that moment.

| Severity | Acknowledge | Resolve | Clock | With the default working day (08:00 to 17:00, Mon to Fri) |
| --- | --- | --- | --- | --- |
| P1 | 60 minutes | 1440 minutes (24 hours) | Every hour (`clock: true`) | 1 hour and 24 hours of elapsed time |
| P2 | 240 minutes | 1620 minutes | Working hours only (`clock: false`) | 240 working minutes (4 working hours) and 1620 (3 working days) |
| P3 | 540 minutes | 5400 minutes | Working hours only | 540 working minutes (1 working day) and 5400 (10 working days) |
| P4 | 1080 minutes | 10800 minutes | Working hours only | 1080 working minutes (2 working days) and 10800 (20 working days) |

Working hours are counted with `addWorkMinutes`, using `workdays`, `holidays`, `workStart` and `workEnd` in the organisation's time zone.

### Rules

- **Assignment does not restart the clock.** Deadlines are counted from when the issue was raised.
- **A severity change recalculates both deadlines** from the original raise time, using the policy in force at the time of the change.
- **A policy change does not alter issues already raised.** Their stored deadlines stay as they were.
- **Near deadline:** when 75% of the time from raising to the resolve deadline has passed (measured in calendar time between the two stored timestamps), the owner gets `flag_near`. It is sent once per resolve deadline, while not resolved.
- **Acknowledge breach:** if the issue is still `raised` after the acknowledge deadline, the owner gets `flag_ack_breach` and the escalation contact gets the same note.
- **Resolve breach:** if the issue is not resolved, closed or accepted after the resolve deadline, the owner and escalation contact get `flag_resolve_breach`. A resolve breach takes priority over an acknowledge breach.
- **Night rule:** P1 issues are checked at any hour. Other severities are checked only when awake (from `sendFrom`).
- **Escalation contact** for an open issue is set when the issue is routed or assigned (see below). It is the person the escalation note goes to.

### Routing an issue

**Ordinary issues** (not confidential):

- Owner: the first active person among the person named when raising, the head of the department named on the issue, and `issueOwnerId`.
- Escalation contact: the first active person among the owner's line manager, the owner's line head, and `executiveId`. The owner is excluded.
- When an issue is assigned, the escalation contact is recalculated from the new owner's line manager, line head and `executiveId`. The previous escalation contact is the last fallback, if still active and not the new owner.
- A P1 issue sends its escalation contact a note when raised. A non-P1 issue does so only when it has no owner.

**Confidential issues.** An issue is confidential when the reporter ticks "confidential", or the category is "Suspected Fraud or Misconduct" or "Confidential Concern".

- Only confidential reports may name people involved. Anyone named cannot be the owner, escalation contact or a notified person, and cannot see the report.
- Owner: the first active person among the person named as owner, `confidentialOwnerId`, and the members with `issues.confidential`, excluding the reporter and anyone named. Members with `issues.confidential` are ordered: `group_ceo`, then `ceo`, then other holders, then `super_admin`.
- Escalation contact: the first active person among `confidentialOwnerId` and the same list, excluding the reporter, the owner and anyone named.
- If neither an owner nor an escalation contact can be found, the reporter gets a 409 error (`no_handler`) and nothing is saved.
- Confidential notifications show a title ending "confidential report <reference>" and the body "Open Titan to read it.". The email is generic.

Issue routing is in `route()` in `src/server/flags.ts`.

## Departmental updates

- When a report period opens, each person due to submit gets `update_requested`. This is sent only when awake.
- After the due time, a person who has not submitted gets `update_missing`, emailed. Their line manager, or else their head, or else the executive contact, also gets it, without email.
- A report submitted with status `off_track` sends `update_off_track` to the line manager.

Templates set the cadence, due day and time, how many days before the due date the request opens (`openDays`, default 2), and who must submit.

## Approval deadlines (workflows)

These use the same working-hours rule as issues P2 to P4.

- Each approval gets a deadline of `hours` working hours from when it opens (default 24).
- When that deadline passes and the approval is still pending, and it is awake, the approver gets `approval_late`.
- Then, once, the approval is escalated. If the step names an escalation person (`escalateTo`), that person is used, and if they cannot be found nobody is escalated to. Otherwise the escalation goes to the approver's manager, or to the executive contact if there is no manager. The recipient gets "Escalated: …". The escalation does not transfer approval authority. Only delegation does that.

## Settings that change each behaviour

| Behaviour | Settings |
| --- | --- |
| Reminder before a due date | `remindDaysBefore`, tenant time zone |
| Overdue stages and who is told | `overdue`, `executiveId`, `sendFrom`, `workdays`, `holidays` |
| Acknowledgement chase | `ackHours`, `sendFrom` |
| Review chase | `sendFrom` (fixed 24 hours) |
| Critical items | Priority of the item only. Not configurable. |
| Issue deadlines | `sla`, `workdays`, `holidays`, `workStart`, `workEnd` |
| Issue routing | `issueOwnerId`, `executiveId`, `confidentialOwnerId`, and member roles with `issues.confidential` |
| Quiet hours | `sendFrom` only |
| Digest | `digest`, `digestTime`, member digest preference |
| Email | Member email preference, `emailDetails`, `SMTP_URL` or `RESEND_API_KEY`, `NOTIFY_FROM`, `APP_URL` |
| How often reminders run | `vercel.json` schedule or an external caller of `/api/cron/tick` |
