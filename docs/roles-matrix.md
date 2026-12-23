# Roles matrix

This document gives the default roles, what each may read and change in each resource, and which capabilities each holds. It then lists the extra rules for each part of the product: commitments, issues, conversations, announcements, updates, trackers, KPIs, contracts, workflows, meetings, strategy, documents, files, briefs, scenarios, connections and exports.

The role tables are copied from `defaultRoles` in `src/server/permissions.ts`. Each organisation receives these roles when it is created (`createTenant` in `src/server/tenancy.ts`). After that, the organisation can change them, so a live tenant may differ.

[permissions.md](permissions.md) covers how scopes are applied to records, decisions and administration.

## Scopes

Scopes are ordered `none` < `own` < `department` < `all`.

| Scope | Records the person can act on |
| --- | --- |
| `none` | None |
| `own` | Records they own. For reading, records where they are a participant also count. |
| `department` | Records they own, plus records whose department is their unit's name or the name of a unit below it. For reading, participants count too. |
| `all` | Every record |

A resource missing from a role's permissions is treated as `none`.

## Default roles against resources

Each cell is `read / write`.

| Role (key) | people | work | decisions | projects | commercial | finance | performance | sources | issues |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Super Administrator (`super_admin`) | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all |
| IT Administrator (`it_admin`) | all / none | own / own | none / none | none / none | none / none | none / none | none / none | none / none | own / own |
| Board Member (`board_member`) | all / none | all / none | all / none | all / none | all / none | all / none | all / none | all / none | all / none |
| Group CEO (`group_ceo`) | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all |
| CEO (`ceo`) | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all |
| Managing Director (`managing_director`) | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all |
| Executive Management (`executive`) | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all |
| Head of Department (`head_of_department`) | all / none | department / department | department / department | department / department | department / department | department / department | department / department | department / department | department / department |
| Regional Manager (`regional_manager`) | all / none | department / department | department / department | department / department | department / department | department / department | department / department | department / department | department / department |
| Project Manager (`project_manager`) | all / none | department / department | own / own | department / department | none / none | none / none | none / none | none / none | department / own |
| Team Leader (`team_leader`) | all / none | department / department | none / none | department / own | none / none | none / none | department / none | none / none | department / own |
| Employee (`employee`) | all / none | own / own | none / none | own / none | none / none | none / none | none / none | none / none | own / own |
| Auditor (`auditor`) | all / none | all / none | all / none | all / none | all / none | all / none | all / none | all / none | all / none |
| External Consultant (`consultant`) | none / none | own / own | none / none | own / none | none / none | none / none | none / none | none / none | own / own |
| Client or External Partner (`partner`) | none / none | none / none | none / none | own / none | none / none | none / none | none / none | none / none | none / none |

## Default roles and capabilities

| Role (key) | Capabilities |
| --- | --- |
| Super Administrator (`super_admin`) | `members.manage`, `members.assign`, `requests.view_all`, `roles.manage`, `tenant.manage`, `audit.read`, `decisions.decide`, `data.export`, `data.import`, `ai.use`, `issues.confidential`, `announcements.publish`, `updates.manage`, `workflows.manage` |
| IT Administrator (`it_admin`) | `members.manage`, `members.assign`, `audit.read` |
| Board Member (`board_member`) | `ai.use` |
| Group CEO (`group_ceo`) | `decisions.decide`, `data.export`, `data.import`, `ai.use`, `announcements.publish`, `updates.manage`, `workflows.manage`, `issues.confidential`, `requests.view_all` |
| CEO (`ceo`) | `decisions.decide`, `data.export`, `data.import`, `ai.use`, `announcements.publish`, `updates.manage`, `workflows.manage`, `issues.confidential`, `requests.view_all` |
| Managing Director (`managing_director`) | `decisions.decide`, `data.export`, `data.import`, `ai.use`, `announcements.publish`, `updates.manage`, `workflows.manage` |
| Executive Management (`executive`) | `decisions.decide`, `data.export`, `data.import`, `ai.use`, `announcements.publish`, `updates.manage`, `workflows.manage` |
| Head of Department (`head_of_department`) | `decisions.decide`, `ai.use` |
| Regional Manager (`regional_manager`) | `decisions.decide`, `ai.use` |
| Project Manager (`project_manager`) | `ai.use` |
| Team Leader (`team_leader`) | `ai.use` |
| Employee (`employee`) | `ai.use` |
| Auditor (`auditor`) | `audit.read`, `data.export` |
| External Consultant (`consultant`) | none |
| Client or External Partner (`partner`) | none |

What each capability allows, as far as the code shows:

| Capability | Used for |
| --- | --- |
| `members.manage` | Invite, change and remove members; view member names and email addresses in administration; manage invitations. |
| `roles.manage` | Create, change and delete roles. |
| `tenant.manage` | Organisation settings, departments, the reminder policy, and ending any delegation. Listing all delegations is also open to `audit.read`. |
| `audit.read` | Read the audit log. Record entries are shown only for resources the reader can read in full. |
| `decisions.decide` | Change a decision's status, create a decision that is not pending, and delete a decision that has been made. |
| `data.export` | Download data. Checked by `/api/v1/exports`. See [Exports](#exports). |
| `data.import` | Import records in bulk. |
| `ai.use` | Use the AI routes (checked in `route-guard.ts`). |
| `issues.confidential` | See and handle confidential issues, unless the person is named in them. |
| `announcements.publish` | Publish and withdraw announcements, and see acknowledgement figures. |
| `updates.manage` | Create and change update templates, and see all updates. |
| `workflows.manage` | Create workflows, and run the ones they own: see, cancel and retry their requests. |
| `requests.view_all` | See every request. With `workflows.manage`, also change and run any workflow. |
| `members.assign` | Give ordinary staff roles without holding that access. Not at the top of the organisation. Super Administrators are told each time. |

## Commitments

A commitment is an `actions` record with a commitment row. The rules below apply through `src/server/commitments.ts`.

### Who can see a commitment

A commitment is visible when the reader:

- owns it, or
- is one of its participants: the assigner, approver, escalation contact or a contributor, or
- has read scope covering it (`department` for their unit, or `all`).

Confidential or named-person restrictions do not apply to commitments.

### Who can take each step

"Owner" is the person responsible. "Assigner" is the person who assigned it. The "boss" is the assigner, or the owner when they assigned it to themselves, or, for someone who is not the owner, any reader whose work write scope covers it.

| Action | Who may take it | Allowed from state | Result |
| --- | --- | --- | --- |
| `accept` | Owner | awaiting confirmation, assigned, reopened | `accepted` |
| `decline` | Owner, when not self-assigned | awaiting confirmation, assigned | `assigned`. Assigner is told. |
| `progress` | Owner, boss, or a contributor | Any not finished or handed in | Chosen state. `blocked` and `at_risk` need a note, and tell the assigner, owner and owner's manager. For `blocked`, the owners of commitments it depends on are also told. |
| `submit` | Owner or boss | Any not finished or handed in | `pending_approval` if there is an approver, `pending_review` if the owner has an assigner, `completed` if self-assigned, `verified_closed` if the boss submits it. |
| `verify` | Reviewer. For `pending_approval`, the approver. Otherwise the boss. The owner can verify only their own self-assigned work. | `pending_review`, `pending_approval`, `completed` | `verified_closed` |
| `return` | Reviewer (not the owner) | `pending_review`, `pending_approval` | `reopened` |
| `reopen` | Boss, or the owner of a completed item | Finished states | `reopened` |
| `cancel` | Boss only | Not finished | `cancelled` |
| `defer`, `deadline` | Boss changes the deadline. The owner may only request a change to a deadline (`deadline`), and the boss then decides. | Not finished | Deadline changed, or request recorded. `defer` also sets `deferred`. |
| `reassign` | Boss only, and only within their own write scope | Not finished | New owner, who must confirm. The new owner cannot be the current owner or the approver. |
| `details` | Owner or boss. Only the boss may change agreed fields: title, outcome, criteria, priority, evidence required, approver, escalation contact, contributors, dependencies, recurrence and due time. | Not `verified_closed` | Details saved |

Other rules:

- No one can approve their own work. An approver cannot be the owner.
- Work that another person assigned cannot be deleted by its owner.
- A verified item can be reopened only by its boss: the person who assigned it, or the owner if they assigned it to themselves.
- A deadline that has been agreed can be changed only with a reason. The owner's change request is recorded and does not change the date.
- Dependencies: work cannot be finished while a commitment it depends on is open. Dependencies must be commitments the caller can see.

## Issues

An issue is a `flag` record. Rules are in `src/server/flags.ts`.

### Who can see an issue

- **Ordinary issues:** the reporter, the owner, and the escalation contact can always see it. So can anyone with issue read scope `all`, and anyone with `department` scope for a matching department.
- **Confidential issues:** visible to the reporter, owner or escalation contact, or to anyone with `issues.confidential`. A person named in the report cannot see it, whatever their role.

### Who can raise an issue

Anyone whose issue write scope is not `none`. Naming people is allowed only in confidential reports. The reporter cannot name themselves, and nobody named can be the owner.

### Who can handle an issue

"Handler" means someone who manages the issue.

- **Ordinary issues:** the escalation contact, anyone with issue write scope `all`, or anyone with write scope `department` whose unit matches the issue's department.
- **Confidential issues:** the escalation contact, or anyone with `issues.confidential`.

### Who can take each step

| Action | Who may take it | Allowed from status | Result |
| --- | --- | --- | --- |
| `acknowledge` | Owner or handler | raised | acknowledged |
| `assign` | Handler or owner. The new owner must be active and not named in the report. | open | New owner, status back to raised. The escalation contact is recalculated. |
| `severity` | Handler | open | New severity, and new deadlines from the original raise time |
| `update` | Owner or handler | open | in progress |
| `resolve` | Owner or handler | open | resolved |
| `close` | Not the owner, and a handler or the reporter | resolved | closed |
| `return` | Not the owner, and a handler or the reporter | resolved | in progress |
| `accept_risk` | Handler, and not the owner | open or resolved | accepted |
| `reopen` | Handler or the reporter | closed or accepted | in progress |

Anyone who can see a confidential issue can also see its history, unless they are named in it.

## Conversations

Conversations are in `src/server/messages.ts`.

- **Insiders** are members whose people read scope is `all`. Consultants and partners are not insiders.
- **Direct, group and channel conversations** are open only to their members. Insiders may also read open channels and join them.
- **Non-insiders** can only use conversations they were added to. They cannot start direct, group or channel conversations (`forbidden`).
- **Record discussions** follow the record's access. Only people who can read the record can open the discussion.
- **Issue discussions** follow the issue's visibility. Named people cannot open them.

### Who can do what

| Action | Who may do it |
| --- | --- |
| Post, read | Members, or anyone who can open a record or issue discussion |
| Edit or delete a message | Author only. Deleted text is hidden but kept for the record. |
| Pin, bookmark | Anyone who can open the conversation |
| Add a member | Owner, in private conversations. Any member can add to an open channel. |
| Remove a member, rename, archive, unarchive | Owner only |
| Leave | Any member, except direct conversations, which can only be hidden |

Mentions only reach people who can open the conversation. In a record discussion, mentions reach only people who can read the record. In an issue discussion, they reach only the reporter, owner or escalation contact, and never a person named in a confidential report.

When the last owner leaves a conversation, the earliest remaining member becomes its owner.

## Announcements

Announcements are in `src/server/announcements.ts`.

- **Publish, withdraw:** `announcements.publish`. Withdrawing is a `PATCH` with `action` `withdraw`.
- **Audience:** if no department is chosen, everyone whose role has people read `all`. If a department is chosen, every active member of that unit and the units below it, whatever their role. Consultants and partners are included only by department.
- **Who sees an announcement:** publishers see all of them, including scheduled and withdrawn ones. Everyone else sees only published, not withdrawn, unexpired announcements for their audience.
- **Read and acknowledge:** only people in the audience. Anyone else gets `not_found`.
- **Acknowledgement figures:** the audience count, the number who confirmed, who has confirmed and when, and who has not. These are shown only to people with `announcements.publish`.

## Updates

Updates are in `src/server/updates.ts`.

- **Submitting:** only the person the entry belongs to. Drafts are saved, and submitted updates cannot be changed.
- **Templates:** `updates.manage` to create or change them.
- **Seeing other people's updates:** the summary and report include an entry when the reader is:
  - the person it belongs to,
  - that person's line manager,
  - in the department, when the reader's work write scope is `department`, or
  - anyone with `updates.manage`.
- **Report:** answers come only from submitted updates. A draft's answers never appear. A person who has only a draft is listed as missing, by name and department.
- **Facts:** only the person the entry belongs to can see the facts Titan has gathered for it.
- **Off-track:** submitting `off_track` notifies the line manager.

## Words used below

- **Staff** (insiders): people read scope is `all`. Consultants and partners are not staff.
- **Read scope** and **write scope**: the scope for the resource named, applied to the item's owner and department.

## Trackers

Rules are in `src/server/trackers.ts`. A tracker gives each person a level: view, edit or manage.

| Person | Level |
| --- | --- |
| The creator | Manage |
| A named person | The level given to them |
| Audience "everyone", for staff | View. Edit if "They can also change rows" is on and work write scope is not `none`. |
| Audience "department" (`unit`) | The same, for people in that department, or with KPI read scope `all` |
| Anyone else | No access |

- Administrators have no special access. A private tracker stays private from them.
- To create a tracker you need work write scope and to be staff. Loading first rows also needs `data.import`.
- View: read rows and history. Edit: add, change and delete rows. Manage: change the design and sharing, archive.
- An archived tracker refuses row changes, for everyone.

## KPIs and scorecards

| What | Who |
| --- | --- |
| See a KPI | Its owner, its validator, or performance read scope |
| Create or change a KPI | Performance write scope. Linking a tracker also needs view on that tracker. |
| Enter a figure | The owner, or performance write scope |
| Confirm a figure | The named validator, never for their own entry |
| See a scorecard | The person it is about, or performance read scope for its department |
| Change a scorecard | Performance write scope for its department |
| Set the company health scorecard | Performance write `all` |

## Contracts and client reports

Contracts use the commercial and finance resources.

| What | Who |
| --- | --- |
| Read a contract | Commercial read scope |
| Create or change a contract; record delivery; prepare, publish and withdraw packs | Commercial write scope |
| Verify delivery | Commercial write, not the person who recorded it |
| Enter money; sign off a month | Finance write scope (receivables), and read on the contract |
| Read a published pack | Client users named on the contract |

The code does not require a different person for signing off a month than for entering the money.

## Workflows and delegation

| What | Who |
| --- | --- |
| Start a request | Staff |
| Approve, reject, send back | The named approver, or their delegate. Never the requester. |
| Cancel a request | The requester, the workflow's owner, or `workflows.manage` with `requests.view_all` |
| Retry a stopped request | The workflow's owner, or `workflows.manage` with `requests.view_all`. Never the requester |
| Create workflows | `workflows.manage` |
| Change a workflow | Its owner, or `workflows.manage` with `requests.view_all` |
| See all requests | `requests.view_all` |
| Hand over your own approvals | Any staff member, to another active staff member |
| End a delegation early | The person who made it, or `tenant.manage` |
| See all delegations | `tenant.manage` or `audit.read` |

A delegate cannot pass the authority on. See [workflows.md](workflows.md).

## Meetings

Meetings are private. **Only the organiser, the minutes approver and the attendees can see one. Administrators cannot.**

| What | Who |
| --- | --- |
| Arrange | Staff |
| Change, cancel, attendance, notes, assign actions, record decisions, send minutes | Organiser |
| Accept or decline; agree to a transcript | Attendees |
| Approve or return minutes | The named approver, never the organiser |
| Mark a decision implemented | The decision owner or the organiser |
| Mark it verified or dropped | The organiser or approver. Verified needs implemented first, and not by the same person. |

A transcript needs consent from everyone who has not declined or been marked away. Withdrawing consent deletes it. Submitted and approved minutes are locked.

## Strategy

| What | Who |
| --- | --- |
| See vision, mission and objectives | All staff |
| See other items | The owner, or performance read scope |
| Add, change, archive | Performance write scope. Vision and mission need write `all`. |
| Record a review | Write scope, or the item's owner |

An item with items below it cannot be archived. A benefit or initiative marked achieved needs evidence.

## Documents

| What | Who |
| --- | --- |
| Write a document | Staff |
| Change, send for approval, archive | Owner only |
| Approve or return | The named approver, never the author |
| Read the approved version | Owner, approver, and the audience: all staff, a department (and units below), or named people |
| Read drafts | Owner and approver only |

- A confidential document cannot be shared with all staff.
- "Keep until" blocks archiving until that date.
- "Restricted" has no extra access effect in the code. Only the audience limits who reads.

## Files

A file follows the item it is attached to.

| Item | Read | Add |
| --- | --- | --- |
| Issue, meeting | Those who can see it | Those who can see it |
| Document | Readers | Owner |
| Tracker row | View | Edit |
| Contract | Commercial read | Commercial write |
| Business records | Anyone who can read the record | Anyone who can change the record, and its contributors and reviewers |

Only the person who uploaded a file can remove it.

## Briefs

- Anyone can make a schedule for themselves. Adding other recipients, or changing another person's schedule, needs `updates.manage`.
- Each edition is built with the reader's own access. It is visible to the reader and to people it was shared with.
- Only the reader can share an edition, and only with staff. `updates.manage` does not give access to other people's editions.
- When shared, personal items are left out of the sections. The summary and the names of KPIs with missing figures are passed on.

## Scenarios

You need receivables read scope. You see your own scenarios, and shared ones if that scope is `all`. Only the owner can change or delete one.

## Connections

You need `data.import` and the right level on the tracker. A connection runs with the access of the person who last saved it. If they lose that access, it fails.

## Exports

`data.export` is checked by `src/app/api/v1/exports/route.ts`, which the screens call before making a file. A tracker manager may export their own tracker without it.

This records who exported, and hides the buttons. It does not stop someone copying data they can already see. Printing needs the same permission, except for client reports shared with the reader. Printed pages carry the person's name, and printing is logged. A single item's calendar file is not checked.

## Ask Titan and AI

`ai.use` is needed for Ask Titan and the AI routes. Search and the Command Centre facts do not need it.
