# API

This document describes the JSON API under `/api/v1`, as implemented in `src/app/api/v1/**/route.ts` and the server modules they call. The tracker, KPI, contract, meeting, strategy, knowledge, brief, connector and intelligence routes are in the later sections of this file.

Routes that use the helpers in `src/server/http.ts` (`route` and `actorRoute`) share the rules in the first sections. Those that do not are noted in their rows.

## Modes

The API works only in shared mode, which needs `DATABASE_URL`.

- Without a database, every route that uses `route` or `actorRoute` returns `404` with code `no_database`.
- `GET /api/v1/session` and `GET /api/v1/workspace` return `{ "ok": true, "mode": "browser" }` instead.

## Sign-in

Sign-in is handled by the `better-auth` library, mounted at `/api/auth/[...all]`. The handler is in `src/app/api/auth/[...all]/route.ts`.

| Item | Behaviour in the code |
| --- | --- |
| Method | Email and password |
| Password length | At least 12 characters, at most 128 in the onboarding forms |
| Sessions | Last 7 days. The expiry is refreshed at most once a day. |
| Password reset | Sends an email. Resetting a password revokes all existing sessions. |
| Two-step verification | Enabled through the library's two-factor plugin |
| Auth rate limit | 100 requests per 60 seconds, counted in the database |
| Sign-in limit per address | 30 sign-in requests in 60 seconds |
| Sign-in limit per account | 10 sign-in requests in 10 minutes for one email address. Over that: 429, code `TOO_MANY_REQUESTS`, "Too many sign-in attempts for this account. Try again in 10 minutes." |
| Limits in tests | The sign-in library limit is off when `NODE_ENV=test` |
| Creating accounts | Only through onboarding (with the setup code) or an invitation. The library's user-create hook refuses any other account creation. |

The `/api/auth` handler is not wrapped by `route`, so the same-origin check below does not apply to it. Whatever protection it has comes from the library. This repository does not configure it further.

Requirements for the server:

- `BETTER_AUTH_SECRET` must be at least 32 characters when `NODE_ENV` is `production`. Otherwise the auth module throws.
- `TITAN_SETUP_CODE` must be at least 12 characters. Onboarding is refused if it is missing or does not match.

### Who the request is acting as

`actorRoute` resolves the caller on every request. It works in this order.

1. There must be a signed-in user. Otherwise `401 unauthenticated`.
2. The organisation is the one named in the `titan-tenant` cookie, if set. Otherwise it is the caller's earliest active membership, by creation date.
3. The caller must hold an active membership in that organisation. Otherwise `403 no_membership`. A requested organisation the caller does not belong to is refused, not silently replaced.
4. If the organisation requires two-step verification and the user has not turned it on, every route returns `403 mfa_required`.

`POST /api/v1/session` sets the `titan-tenant` cookie. It is `HttpOnly`, `SameSite=Lax`, valid for one year, and marked `Secure` in production.

## Same-origin rule

For any request other than `GET` or `HEAD`, `route` requires an `Origin` header.

- The origin's host must match the request host. The host is `x-forwarded-host` if present, otherwise `host`.
- A missing or mismatched origin returns `403 bad_origin`.

This protects cookie-authenticated writes from other sites. Routes that do not use `route` (the session `GET`, the workspace `GET`, and the auth and cron handlers) are not affected.

## Limits

| Limit | Scope | Window | Result when exceeded |
| --- | --- | --- | --- |
| Sending messages | Per member | 60 per 60 seconds | `403 rate_limited` |
| Invitations | Per organisation | 100 per hour | `403 rate_limited` |
| Invitation acceptance | Per user | 10 per 600 seconds | `403 rate_limited` |
| Onboarding | Per client address (first `x-forwarded-for` value, else `local`) | 10 per 600 seconds | `403 rate_limited` |

The rate limit returns `403`, not `429`.

## Responses

Successful responses are `{ "ok": true, ...fields }` with `Cache-Control: no-store`. Only the fields listed in the table are returned.

Errors are `{ "ok": false, "error": "<message>", "code": "<code>" }`. The `problems` field is passed through when an error carries it. None of the routes below set it.

Codes:

| Code | HTTP | Meaning |
| --- | --- | --- |
| `invalid` | 400 | Request body or query failed validation. `error` holds the first validation message. Also used for malformed JSON (`Invalid JSON body.`). |
| `error` | 400 | Business rule refused, such as an unknown department. This is the default code for messages without a specific code. |
| `unauthenticated` | 401 | No signed-in user. |
| `forbidden` | 403 | The caller lacks the capability or scope, or the action is not theirs. |
| `bad_origin` | 403 | Same-origin check failed. |
| `no_membership` | 403 | Signed in, but not a member of the requested organisation. |
| `mfa_required` | 403 | Organisation requires two-step verification. |
| `rate_limited` | 403 | See Limits. |
| `bad_setup_code` | 403 | Onboarding setup code is wrong. |
| `self_approval` | 403 | A person tried to approve their own request. |
| `not_found` | 404 | Not found, or not visible to the caller. Hidden records are reported as not found, not as forbidden. |
| `no_database` | 404 | Shared mode is not configured. |
| `bad_invitation` | 404 or 409 | Invitation is unknown, expired or already used. |
| `wrong_state` | 409 | The item has moved on since the caller last loaded it. |
| `conflict` | 409 | Version check failed. Someone else changed it. |
| `exists` | 409 | Name or key already in use. Also returned for database unique violations. |
| `in_use` | 409 | Cannot delete because it is used or has contents. |
| `last_admin` | 409 | Change would leave no active administrator. |
| `archived` | 409 | Conversation is archived. |
| `deleted` | 409 | Message was deleted. |
| `submitted` | 409 | Update was already submitted. |
| `no_handler` | 409 | No one is available to receive a confidential report. |
| `account_exists` | 409 | An account with this email already exists. |
| `reason_required` | 400 | Commitment deadline is agreed, so a reason is needed. |
| `evidence_required` | 400 | Evidence is required before closing a commitment. |
| `dependency_open` | 400 | A commitment this one depends on is still open. |
| `mfa_first` | 400 | Turn on two-step verification before requiring it. |
| `internal` | 500 | Unexpected error. Details are written to the server log only. |

## Endpoints

"Signed-in member" means any active member of the organisation. Scope rules that narrow what they see or change are described in [roles-matrix.md](roles-matrix.md).

| Method | Path | Purpose | Who may call | Main request fields | Main error codes |
| --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/admin` | Administration overview: organisation, members, departments, roles and pending invitations. | Anyone with `members.manage`, `roles.manage` or `tenant.manage`. Members and invitations are included only with `members.manage`. | none | `forbidden` |
| GET | `/api/v1/admin/audit` | Audit log, newest first, 50 per page. Shows only records the caller can read in full. | `audit.read` | query `before` (entry id, for paging), `kind` (entity name) | `forbidden` |
| DELETE | `/api/v1/admin/invitations` | Revoke a pending invitation. | `members.manage` | `id` | `not_found` |
| PATCH | `/api/v1/admin/members` | Change a member's role, department, manager, job title or status. Removing a member moves their direct reports to the removed member's manager. | `members.manage`. Cannot change own access. | `id`; optional `role`, `orgUnitId`, `managerId`, `jobTitle`, `status` (`active`, `suspended`, `removed`) | `forbidden`, `not_found`, `error` (unknown role, department or manager; manager loop), `last_admin` |
| GET | `/api/v1/admin/policy` | Current reminder and escalation settings, and the active members list. | `tenant.manage` | none | `forbidden` |
| PUT | `/api/v1/admin/policy` | Save the reminder and escalation settings. Field list in [escalation.md](escalation.md#settings). | `tenant.manage` | Policy object: `workdays`, `workStart`, `workEnd`, `holidays`, `sendFrom`, `digest`, `digestTime`, `ackHours`, `remindDaysBefore`, `overdue`, `executiveId`, `issueOwnerId`, `confidentialOwnerId`, `sla`. Omitted fields take defaults. | `invalid`, `error` (non-active member chosen), `forbidden` |
| PUT | `/api/v1/admin/roles` | Create a role (omit `key`), or change a role's name and permissions. | `roles.manage`. The caller must already hold every access the role grants. | `key` (to change), `name`, `permissions` (`resources` with `read` and `write` for each resource, and `capabilities`) | `forbidden` (wider than the caller's own access; the Super Administrator role; the caller's own role), `not_found`, `exists`, `last_admin`, `invalid` |
| DELETE | `/api/v1/admin/roles` | Delete a custom role. | `roles.manage` | `key` | `error` (built-in roles cannot be deleted), `in_use`, `forbidden`, `not_found` |
| PATCH | `/api/v1/admin/tenant` | Change organisation name, currency, time zone, the two-step verification requirement, and whether emails show details. All five fields are required. | `tenant.manage` | `name`, `currency` (three capital letters), `timezone`, `requireMfa`, `emailDetails` | `error` (unknown time zone; `mfa_first`), `exists`, `invalid` |
| PUT | `/api/v1/admin/units` | Create or rename a department (organisation unit), and set its parent and head. | `tenant.manage` | `id` (omit to create), `name`, `type` (`subsidiary`, `country`, `region`, `branch`, `business_unit`, `department`, `team`, `cost_centre`), `parentId`, `headId` | `exists`, `error` (parent not chosen, head not active, organisation root renamed here, unit placed inside itself), `not_found` |
| DELETE | `/api/v1/admin/units` | Delete a department that has no units, people or records. | `tenant.manage` | `id` | `in_use`, `error` (organisation root), `not_found` |
| GET | `/api/v1/announcements` | Announcements the caller may see. Publishers see all, including scheduled and withdrawn ones. Others see published, not withdrawn, in their audience. | Signed-in member | none | none specific |
| POST | `/api/v1/announcements` | Publish an announcement now, or at `publishAt`. | `announcements.publish` | `kind` (`Announcement`, `Policy update`, `Management directive`, `Emergency`, `Recognition`, `Operational instruction`), `title` (up to 200), `body` (up to 20,000), `unitId`, `mustAcknowledge`, `publishAt`, `expiresAt` (ISO times; expiry must be after publish) | `forbidden`, `invalid`, `error` (unknown department) |
| PATCH | `/api/v1/announcements` | Mark an announcement read or acknowledged, or withdraw it. | `read` and `acknowledge`: anyone in the audience. `withdraw`: `announcements.publish`. | `id`, `action` (`read`, `acknowledge`, `withdraw`) | `not_found` (not visible, not yet published, or withdrawn), `forbidden` (withdraw without rights) |
| GET | `/api/v1/commitments/history` | Change history of one commitment, newest first, up to 500 entries. | Anyone who can read the commitment | query `id` | `not_found` |
| GET | `/api/v1/commitments` | Commitments the caller can see, with an overdue flag and a `manages` flag. | Signed-in member. Rows depend on read scope for work. | none | none specific |
| POST | `/api/v1/commitments` | Create a commitment for each owner listed. | Anyone whose work write scope covers each owner | `title`, `owners` (membership ids, at least one), `dueDate` (`YYYY-MM-DD`), `priority` (`Low`, `Medium`, `High`, `Critical`), `department`, `dueTime`, `description`, `outcome`, `criteria`, `evidenceRequired`, `approverId`, `escalateTo`, `contributors`, `dependsOn`, `recurrence` (`daily`, `weekly`, `monthly`, `quarterly`) | `forbidden` (owner outside write scope), `error` (inactive owner, approver is the owner, circular dependency), `not_found` (dependency not visible) |
| PATCH | `/api/v1/commitments` | Take one step on a commitment. The step is chosen by `action`. Who may take each step is in [roles-matrix.md](roles-matrix.md#commitments). | Signed-in member with a part in the commitment (owner, assigner, approver, contributor, or in scope for managing) | `id`, `action`: `accept`, `decline`, `progress` (`state`, `progress`, `note`), `submit`, `verify`, `return`, `reopen`, `cancel`, `defer`, `deadline` (`due`, `reason`), `reassign` (`owner`, `reason`), `details` (`details` object). `reason` is at least 3 characters where required. | `not_found`, `forbidden`, `wrong_state`, `error` (blocked or at risk needs a note; deadline reason needed), `evidence_required`, `dependency_open`. A deadline asked for by the owner returns `{ "requested": true }`. |
| GET | `/api/v1/conversations` | Conversations the caller belongs to, with unread counts and members. Open channels they could join are listed for insiders. | Signed-in member | none | none specific |
| POST | `/api/v1/conversations` | Start a direct conversation, group, channel, or discussion about a record. | Insiders (people read `all`) for direct, group and channel. A record discussion needs read access to that record. | `kind`: `direct` (`member`); `group` (`members` 1 to 200, `name`); `channel` (`name`, `topic`, `open`, `members`); `record` (`collection`, `recordId`) | `forbidden` (not an insider, for non-record kinds), `not_found` (record not visible), `error` (choose someone else; inactive member) |
| PATCH | `/api/v1/conversations` | Join, leave, hide, show, archive, unarchive, rename, add or remove a member. | Conversation members. `archive`, `unarchive`, `rename` and `remove` need an owner. Adding to a closed conversation needs an owner. | `id`, `action`, `member` (`add`, `remove`), `name` and `topic` (`rename`) | `not_found`, `forbidden` (owner only), `error` (direct-conversation rules; record discussions follow record access) |
| GET | `/api/v1/delegations` | Delegations the caller gave or received. All of them for `tenant.manage` or `audit.read`. | Signed-in member | none | none specific |
| POST | `/api/v1/delegations` | Let another member approve requests for the caller's authority, for a date range. | Signed-in member. The recipient must have people read `all`. | `toId`, `startsOn`, `endsOn` (`YYYY-MM-DD`; end not in the past; at most one year after start), `workflowIds` (optional), `limitAmount` and `currency` (both or neither), `reason` (3 to 500 characters) | `error` (choose someone else; end date passed; more than a year; not an active member of staff; unknown workflow), `invalid` |
| DELETE | `/api/v1/delegations` | End a delegation early. | The delegator, or anyone with `tenant.manage` | `id` | `not_found` |
| POST | `/api/v1/invitations` | Invite someone by email. Returns a link valid for seven days, and whether the email was sent. | `members.manage` | `email`, `name`, `role` (role key), `orgUnitId` (optional) | `rate_limited`, `forbidden` (role wider than the caller's access), `error` (unknown role or department), `exists` (name or email already a member) |
| POST | `/api/v1/invitations/accept` | Join another organisation with the account already signed in. | Signed-in user whose email matches the invitation | `token` | `unauthenticated`, `rate_limited`, `forbidden` (different email), `bad_invitation` |
| GET | `/api/v1/issues` | Issues the caller can see, with the deadline settings for each severity. | Signed-in member. Rows depend on issue read scope and handling rights. | none | none specific |
| POST | `/api/v1/issues` | Raise an issue. | Any member whose issue write scope is not `none` | `category` (16 values, listed in `flags.ts`), `severity` (`P1` to `P4`), `title`, `description`, `impact`, `evidence`, `confidential`, `implicated` (confidential reports only), `relatedCollection`, `relatedId`, `department`, `ownerId`, `targetDate` | `forbidden`, `error` (named people in a non-confidential report; reporter named; named person chosen as owner), `not_found` (related record not visible), `no_handler`, `invalid` |
| PATCH | `/api/v1/issues` | Take one step on an issue: `acknowledge`, `assign`, `severity`, `update`, `resolve`, `close`, `return`, `accept_risk` or `reopen`. | Depends on the action. See [roles-matrix.md](roles-matrix.md#issues). | `id`, `action`; `ownerId` and `reason` (`assign`); `severity` and `reason` (`severity`); `corrective_action`, `root_cause`, `target_date`, `note` (`update`); `resolution` (at least 3 characters) and `root_cause` (`resolve`); `note` (`close`); `reason` (`return`, `accept_risk`, `reopen`) | `not_found` (not visible), `forbidden`, `wrong_state`, `error` |
| GET | `/api/v1/issues/history` | History of one issue, newest first, up to 500 entries. | Anyone who can see the issue | query `id` | `not_found` |
| GET | `/api/v1/messages` | Messages in a conversation (latest 100, oldest first), pinned messages, or the edit history of one message. | Members of the conversation. Record discussions follow the record's access. | query `conversation`, `after`, `before` (message ids, for paging), or `versions` (message id) | `not_found`, `deleted` (history of a deleted message) |
| POST | `/api/v1/messages` | Send a message. | Anyone who can open the conversation. Joining an open channel happens on first post. | `conversationId`, `body` (1 to 10,000 characters), `replyTo` (message id in the same conversation), `mentions` (up to 50 member ids) | `rate_limited` (60 per minute), `not_found`, `archived`, `error` (reply not in this conversation) |
| PATCH | `/api/v1/messages` | Edit or delete a message, or pin, unpin, bookmark or unbookmark it. | Edit and delete: the author only. Pin, unpin, bookmark, unbookmark: anyone who can open the conversation. | `id` (message id), `action` (`edit`, `delete`, `pin`, `unpin`, `bookmark`, `unbookmark`), `body` (for `edit`) | `forbidden` (not the author), `not_found`, `deleted` |
| GET | `/api/v1/messages/search` | Search message text in the caller's conversations. Returns up to 50 results. | Signed-in member | `q` (at least 2 characters unless `saved=1`), `saved=1` (bookmarked messages only) | none specific |
| POST | `/api/v1/messages/convert` | Turn a message into a commitment, an issue or a decision. | Anyone who can open the message and has the right to create the item | `messageId`, `to` (`commitment`, `issue`, `decision`), and the matching object: `commitment` (commitment fields), `issue` (issue fields), or `decision` (`title`, `owner`, `deadline`) | `not_found`, `forbidden`, `error` (inactive owner), `no_handler` |
| GET | `/api/v1/notifications` | The caller's notifications, newest first, up to 300. Archived and snoozed ones are hidden unless `view=all`. | Signed-in member (own only) | query `view=all` | none specific |
| POST | `/api/v1/notifications` | Mark the caller's own notifications read, unread, acknowledged, archived, restored or snoozed. | Signed-in member (own only) | `ids` (1 to 300), `action` (default `read`), `until` (required for `snooze`) | `invalid`, and a 400 with no `code` for snooze without `until` |
| POST | `/api/v1/onboarding` | Create an organisation with the setup code, or join with an invitation and a new password. | Public. No sign-in needed. | `kind`: `create` (`setupCode`, `organisation`, `name`, `email`, `password`); `accept` (`token`, `password`). Password 12 to 128 characters. | `bad_setup_code`, `rate_limited`, `account_exists`, `bad_invitation`, `invalid` |
| GET | `/api/v1/preferences` | The caller's email and digest preferences. Both default to `on`. | Signed-in member | none | none specific |
| PUT | `/api/v1/preferences` | Save email and digest preferences. Critical alerts are emailed whatever the email setting. | Signed-in member | `email` (`on`, `off`), `digest` (`on`, `off`) | `invalid` |
| POST | `/api/v1/records/import` | Import up to 5,000 records as one all-or-nothing batch. | `data.import` | `items`: list of `{ collection, data }` | `forbidden`, `invalid`, `error` (over 5,000), and the error from the first record that fails (see the records row below) |
| GET | `/api/v1/records` | Records the caller can read. | Signed-in member. Rows depend on read scope per collection. | none | none specific |
| PUT | `/api/v1/records` | Create or update one record. | Signed-in member with write scope covering the record | `collection`, `data` (object; `id` optional), `expectedVersion` (optional; a mismatch is refused) | `forbidden`, `not_found`, `conflict`, `error` (unknown record type; record over 64 KB; id over 200 characters; members managed in Settings instead), `reason_required`, `evidence_required`, `dependency_open` (commitments), `forbidden` (decision authority) |
| DELETE | `/api/v1/records` | Soft-delete one record. | Write scope covering the record. Making a decision that is no longer pending needs `decisions.decide`. A commitment assigned by someone else cannot be deleted by its owner. | `collection`, `id` | `not_found`, `forbidden` |
| GET | `/api/v1/requests` | Requests the caller can see. With `id`, also the approval steps and history of that request. | Signed-in member. Shows requests the caller asked for, owns the workflow of, is an approver or delegate for, or all of them with `workflows.manage`. | query `id` (optional) | none specific |
| POST | `/api/v1/requests` | Start a request form, resubmit a returned request, approve, reject, return, cancel, or retry a stuck run. | Start: insiders, for active request forms. Resubmit: the requester. Approve, reject, return: the person waiting for that approval, or their delegate. Cancel: the requester, or `workflows.manage`. Retry: `workflows.manage`, and not the requester. | `action` (`start`, `resubmit`, `approve`, `reject`, `return`, `cancel`, `retry`); `workflowId` and `data` (`start`); `id` and `data` (`resubmit`); `id` and `note` (decisions; note needed for `reject` and `return`); `id` (`cancel`, `retry`) | `not_found`, `forbidden`, `self_approval`, `wrong_state`, `error` (say why), `invalid` (form answers) |
| GET | `/api/v1/session` | Current sign-in: mode, organisations, active organisation, user and role. | Signed-in user | none | `unauthenticated`, `no_membership`, `mfa_required` |
| POST | `/api/v1/session` | Switch the active organisation. Sets the `titan-tenant` cookie. | Signed-in user who is a member of that organisation | `tenantId` | `unauthenticated`, `no_membership`, `mfa_required`, `no_database` |
| PUT | `/api/v1/state` | Save the caller's own list of reviewed items. | Signed-in member | `key` (only `reviewed`), `value` (up to 2,000 strings) | `invalid` |
| GET | `/api/v1/updates` | The caller's own updates and their status. Also period summaries for people the caller may read, and templates for `updates.manage`. With `facts`, facts Titan already holds for one of the caller's entries. | Signed-in member | query `facts` (entry id) | `not_found` (with `facts`) |
| POST | `/api/v1/updates` | Save or submit one of the caller's own updates. | The person due to submit | `id` (entry), `answers` (question key to text, up to 8,000 characters each), `status` (`on_track`, `at_risk`, `off_track`, or null), `submit` (boolean). Submitting needs all required answers and a status. | `not_found`, `submitted`, `error` (required answer missing; no status chosen) |
| GET | `/api/v1/updates/report` | Combined report for one period: answers grouped by purpose, who is missing, statuses, and suggested actions. | Anyone who can read the period's updates: all with `updates.manage`, otherwise the caller's own, direct reports, or the department when work write scope is `department` | query `template`, `period` | `not_found` (nothing to show) |
| GET | `/api/v1/updates/templates` | The default questions for a new template. | Signed-in member | none | none specific |
| PUT | `/api/v1/updates/templates` | Create or change an update template. | `updates.manage` | `id` (to change), `name`, `cadence` (`daily`, `weekly`, `monthly`, `quarterly`, `annual`), `dueDay`, `dueTime`, `openDays`, `audience` (`everyone`, `heads`, `unit`, `people`), `unitId`, `people`, `questions` (`key`, `label`, `purpose`, `required`), `active` | `forbidden`, `invalid` (for example, "Choose a department."), `error` (unknown department), `not_found` |
| GET | `/api/v1/workflows` | Workflows the caller can use. Everyone sees active request forms. `workflows.manage` sees full definitions, and run counts only for workflows it can change. Non-insiders get an empty list. | Signed-in member | none | none specific |
| POST | `/api/v1/workflows` | Create or change a workflow. With `preview`, returns how many items an automatic workflow would start on now, and saves nothing. | `workflows.manage` | `workflow` (`name`, `fields`, `amountField`, `currency`, `trigger`, `steps`, `active`, and `id` and `version` when changing), `preview` (boolean) | `forbidden`, `conflict` (version changed by someone else), `invalid`, `error` (unknown role; inactive member) |
| GET | `/api/v1/workspace` | Everything the signed-in member may see in one request: records, members, departments, tenant, and the caller's role. | Signed-in member | none | `unauthenticated`, `no_membership`, `mfa_required` |

## Extra request limits

| Route | Limit | Counted per |
| --- | --- | --- |
| `POST /api/v1/ask` | 30 in 60 seconds | member |
| `GET /api/v1/intelligence` | 30 in 60 seconds | member |
| `GET /api/v1/search` | 60 in 60 seconds | member |
| `POST /api/v1/files` | 60 in 10 minutes | member |
| `POST /api/v1/briefs` (make) | 10 in 10 minutes | member |
| `PATCH /api/v1/connectors` (fetch now) | 10 in 60 seconds | member |
| `POST /api/v1/hooks/[id]` | 120 in 60 seconds | connection |

Going over one of these returns 403 with code `rate_limited`.

## Trackers

| Method | Path | Purpose | Who |
| --- | --- | --- | --- |
| GET | `/api/v1/trackers` | List trackers. With `?id=`, one tracker with its rows and linked names. | Anyone who can view the tracker |
| POST | `/api/v1/trackers` | Create a tracker (`tracker`, optional `rows` up to 20,000). | Work write scope not `none` and people read `all`. First rows also need `data.import`. |
| PATCH | `/api/v1/trackers` | `{id, archived}`, or `{id, version, tracker}` to change the design. | Manage level |
| POST | `/api/v1/trackers/rows` | Add or change 1 to 20,000 rows: `{trackerId, imported, rows: [{id?, version?, data}]}`. | Edit level. `data.import` if `imported`, or more than 500 new rows. |
| DELETE | `/api/v1/trackers/rows` | `{trackerId, ids, restore}`. Rows are soft-deleted. | Edit level |
| GET | `/api/v1/trackers/history?tracker=&row=` | The latest 200 changes to a row, field by field. | View level |

- Design fields: `name`, `description`, `fields` (1 to 100), `widgets` (up to 30), `rules` (up to 30), `keyField`, `audience` (`private`, `unit`, `everyone`), `unitId`, `audienceEdits`, `people` (up to 500, each `view`, `edit` or `manage`).
- Field types: `text`, `long`, `number`, `currency`, `percent`, `date`, `choice`, `yesno`, `person`, `link`, `formula`.
- A tracker holds at most 20,000 rows. If any row is wrong, nothing is saved: 400 `row_errors`, with a `problems` list.
- A change of column type is refused if stored rows do not fit. An archived tracker refuses edits (409 `archived`). A stale `version` gives 409 `conflict`.
- With a key column, an import updates the row with the same value (case is ignored).

## KPIs and scorecards

| Method | Path | Purpose | Who |
| --- | --- | --- | --- |
| GET | `/api/v1/kpis` | KPIs, with the last 800 days of figures and what you may do. | Owner, validator, or performance read scope |
| POST | `/api/v1/kpis` | Create or change a KPI. | Performance write scope covering its owner or department |
| POST | `/api/v1/kpis/readings` | Enter a figure: `{kpiId, date, value, note, evidence}`. | Owner, or performance write scope. Not for tracker-fed KPIs. No future dates. |
| POST | `/api/v1/kpis/import` | Departments, KPIs and past figures from one file, in one transaction. With `preview: true`, nothing is saved. Returns counts, problems and notes by sheet and row. Sends no alerts about past figures. | `data.import` and performance write scope; departments also need `tenant.manage`. 20 a minute. |
| PATCH | `/api/v1/kpis/readings` | Confirm a figure: `{kpiId, period}`. | The named validator, not for their own entry |
| GET, POST, DELETE | `/api/v1/scorecards` | Scorecards: subject, 1 to 100 KPIs with weights. | See: the named person, or performance read scope. Change: performance write scope. |

- Frequencies run from daily to annual. Direction is `higher` or `lower`. The validator cannot be the owner.
- Changing a figure removes its confirmation. Each figure keeps the target and limit that applied when it was entered.
- Only one scorecard can be the company health scorecard. It needs performance write `all`.

## Contracts and client packs

| Method | Path | Purpose | Who |
| --- | --- | --- | --- |
| GET, POST | `/api/v1/contracts` | List, create and change contracts. | Read: commercial read scope. Write: commercial write scope. |
| POST | `/api/v1/contracts/periods` | `deliver`: `{entitled, delivered, deliveryNote}`. Resets verification and reconciliation. | Commercial write |
| POST | `/api/v1/contracts/periods` | `verify`. | Commercial write, not the person who recorded delivery |
| POST | `/api/v1/contracts/periods` | `money`: `{earned, deductions, invoiceRef, invoiced, invoiceDue, paid, note}`. Resets reconciliation. | Finance (receivables write scope) |
| POST | `/api/v1/contracts/periods` | `reconcile`: `{note}`. A mismatch without a note gives 409 `unexplained`. | Finance |
| GET | `/api/v1/contracts/packs` | Packs published for you as a client user. | Client users named on the contract |
| POST | `/api/v1/contracts/packs` | `prepare`, `publish`, `withdraw`. | Commercial write |

A month is `YYYY-MM` within the contract dates. A pack is a fixed copy. Confidential issues are never offered for it.

## Workflows, requests and delegation

The `workflows`, `requests` and `delegations` rows are in the table above. The rules are in [workflows.md](workflows.md).

- `GET /api/v1/workflows` returns nothing to people who are not staff. Everyone else sees active request forms. `workflows.manage` also sees triggers, steps and run counts. `POST` accepts `{workflow, preview}`.
- `POST /api/v1/requests` actions: `start`, `resubmit`, `approve`, `reject`, `return`, `cancel`, `retry`.

## Meetings

| Method | Path | Purpose | Who |
| --- | --- | --- | --- |
| GET | `/api/v1/meetings` | Your meetings. `?id=` reads one. `?id=&agenda` suggests an agenda. | Organiser, approver, attendees. Suggest: organiser. |
| POST | `/api/v1/meetings` | Arrange or change a meeting. | Arrange: staff. Change: organiser. |
| PATCH | `/api/v1/meetings` | `respond`, `consent`, `attendance`, `notes`, `assign`, `decide`, `track`, `approve`, `cancel`, `submit`, `return`. | See [roles-matrix.md](roles-matrix.md#meetings) |

Errors include `wrong_state`, `locked`, `no_consent` and `conflict`.

## Strategy

| Method | Path | Purpose | Who |
| --- | --- | --- | --- |
| GET | `/api/v1/strategy` | Items. | See [roles-matrix.md](roles-matrix.md#strategy) |
| POST | `/api/v1/strategy` | Add or change an item. | Performance write scope |
| PATCH | `/api/v1/strategy` | `review {id, status, note, nextReview}` or `archive {id}`. | Review: write scope or the item's owner. Archive: write scope, no items below. |

## Documents and files

| Method | Path | Purpose | Who |
| --- | --- | --- | --- |
| GET | `/api/v1/documents` | List, or read one with `?id=` and optional `&version=`. | Readers, owner, approver |
| POST | `/api/v1/documents` | `{document, body, note}`. Body up to 500,000 characters. | Write: staff. Change: owner only. |
| PATCH | `/api/v1/documents` | `submit`, `approve`, `return`, `acknowledge`, `archive`. | See [roles-matrix.md](roles-matrix.md#documents) |
| GET | `/api/v1/files` | List with `?collection=&id=`. Download with `?file=`. | People who can read the item |
| POST | `/api/v1/files` | Multipart `file`, `collection`, `id`. | See [roles-matrix.md](roles-matrix.md#files) |
| DELETE | `/api/v1/files` | `{id}`. | The person who uploaded it |

Files are at most 10 MB. Allowed types: pdf, doc, docx, xls, xlsx, ppt, pptx, csv, txt, md, png, jpg, jpeg, webp, gif, zip, eml, msg. Storage per organisation is `TITAN_STORAGE_MB` (default 2,048 MB). Downloads are sent as attachments.

## Search, intelligence and Ask Titan

| Method | Path | Purpose | Who |
| --- | --- | --- | --- |
| GET | `/api/v1/search?q=` | 2 to 200 characters. Records, issues, document sections, your conversations, meetings, KPIs, contracts, trackers and rows. At most 120 results. | Signed in; results follow your access |
| GET | `/api/v1/intelligence` | `{facts, day, currency, health, missing, insights}`. | Signed in; results follow your access |
| POST | `/api/v1/ask` | `{question, mode, history, config}`. Question 3 to 1,000 characters, history up to 5. Returns `answer`, `by` (`ai` or `rules`), `sources`, `period`, `freshness`, `assumptions`, `limitations`, `nextSteps`, `insights`. | `ai.use` |

Modes: `chief`, `finance`, `operations`, `commercial`, `people`, `risk`, `strategy`, `projects`, `compliance`, `knowledge`. See [ai.md](ai.md).

## Briefs and scenarios

| Method | Path | Purpose | Who |
| --- | --- | --- | --- |
| GET | `/api/v1/briefs` | `?id=` reads an edition; otherwise editions and schedules. | Editions: the reader and people it was shared with |
| POST | `/api/v1/briefs` | Save a schedule: `name`, `cadence`, `dueDay`, `time`, `recipients`, `sections`, `department`, `active`. | Anyone for themselves; other recipients need `updates.manage` |
| PATCH | `/api/v1/briefs` | `make {scheduleId}` or `share {id, people}`. | Make: a recipient. Share: the reader. |
| GET, POST, DELETE | `/api/v1/scenarios` | Model: `currency`, `months` (1 to 60), `cash`, `lines` (1 to 100). | Needs receivables read. See own, and shared ones if receivables read is `all`. Change own only. |

## Connections and incoming data

| Method | Path | Purpose | Who |
| --- | --- | --- | --- |
| GET | `/api/v1/connectors` | Connections for trackers you can view. Empty without `data.import`. | `data.import` |
| POST | `/api/v1/connectors` | Create or change. `kind` `pull` or `webhook`; `format` `json` or `csv`; `everyMinutes` 15 to 44,640 (default 1,440). Pull addresses must be https. | `data.import` and manage level on the tracker |
| PATCH | `/api/v1/connectors` | Fetch now (pull only). | `data.import` and edit level |
| DELETE | `/api/v1/connectors` | `{id, action}`: `delete`, `forgetKey`, `newToken`. | `data.import` and manage level |
| POST | `/api/v1/hooks/[id]` | A system sends data. `Authorization: Bearer <token>`. | Holder of the token |

The hook needs no session and no same-origin header. It takes up to 10 MB, as a list or one object. It returns `{ok, status, message, received, created, updated, rejected, problems}` with 200 or 400, or 401 for a bad token. The token is shown once and only its hash is kept. A connection runs with its owner's current access.

## Exports

`POST /api/v1/exports` with `{name, rows, trackerId?}` records that someone is about to download data. With a tracker you need `data.export` and view level, or manage level. Without a tracker you need `data.export`. See [roles-matrix.md](roles-matrix.md#exports) for the limits of this check.

## Health and scheduler

| Method | Path | Purpose | Who |
| --- | --- | --- | --- |
| GET | `/api/health` | `{ok, database, scheduler}`. Scheduler is `ok`, `late` or `never run`. Returns 503 unless the scheduler ran in the last 45 minutes, or the database fails. In browser mode: `{ok, mode: "browser"}`. | Anyone |
| GET | `/api/cron/tick` | Run background work. `Authorization: Bearer <CRON_SECRET>` (at least 16 characters). | The scheduler |

## Access administration
| Method | Path | Purpose | Needs |
| --- | --- | --- | --- |
| POST | `/api/v1/admin/departments` | Link a name found on records to a department: `{name, unitId}`. | `tenant.manage` |
| DELETE | `/api/v1/admin/departments` | Stop using a linked name: `{id}`. Records already moved stay. | `tenant.manage` |
| DELETE | `/api/v1/admin/two-step` | Reset someone's two-step verification and sign them out: `{id}`. Not for yourself, or for people who belong to another organisation too. | `members.manage` |

`POST /api/v1/onboarding` with `kind: "create"` takes `requireMfa`, which is true unless sent as false.
