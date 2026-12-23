# Permissions

This document describes the permission model as implemented in `src/server/permissions.ts`, `src/server/tenancy.ts` and `src/server/records.ts`. It covers the default roles that are copied into each new tenant. A tenant can change its roles afterwards, so the tables below show the defaults, not necessarily what a given tenant holds.

## Scopes

Scopes are ordered: `none` < `own` < `department` < `all`.

| Scope | Meaning |
| --- | --- |
| `none` | No access. Records in this resource are not returned, and writes are refused. |
| `own` | Records whose `owner_id` is the actor's membership. |
| `department` | Records owned by the actor, plus records whose `department` text matches the name of the actor's org unit or any unit below it. |
| `all` | Every record in the tenant. |

Notes from the code:

- A resource with no entry in a role's permissions is treated as `none` (`scopeFor` falls back to `none`).
- `department` matching compares the record's department text with org unit **names** (exact, case-sensitive). The actor's unit list comes from the org tree below the actor's own unit (`resolveActor`). An actor with no org unit has an empty list, so `department` gives them only their own records.
- Reads are filtered in SQL (`listRecords`). Writes and deletes check the same rules in code (`inScope`).

## Resources and their collections

| Resource | Collections |
| --- | --- |
| `people` | `users` |
| `work` | `tasks`, `actions` |
| `decisions` | `decisions` |
| `projects` | `projects` |
| `commercial` | `opportunities` |
| `finance` | `financeMetrics`, `financeLedger`, `receivables` |
| `performance` | `kpis`, `operationMetrics` |
| `sources` | `dataSources` |

## Capabilities

| Capability | Meaning in the code |
| --- | --- |
| `members.manage` | Invite, edit, suspend and remove members (`onboarding.ts`, `admin.ts`). |
| `roles.manage` | Create, change and delete roles (`admin.ts`). |
| `tenant.manage` | Change organisation settings and departments (`admin.ts`). |
| `audit.read` | Read the audit log. Record entries appear only for resources the reader can read in full (`admin.ts`). |
| `decisions.decide` | Checked in `records.ts` when a decision's status changes (see below). |
| `data.export` | Not enforced yet. |
| `data.import` | Checked by `requireCapability` in the records import route. |
| `ai.use` | Checked by `requireCapability` in `src/server/route-guard.ts`. |

## Administration rules

- Nobody can grant, or edit someone who holds, more access than they have themselves.
- Nobody can change their own role, department or status, or edit their own role. `super_admin` cannot be edited.
- At least one active person must keep `members.manage`, `roles.manage` and `tenant.manage`. Changes are serialised per organisation so simultaneous requests cannot break this.
- Names and email addresses in the administration data go only to people with `members.manage`.
- A role that has ever been used cannot be deleted. A department must be empty of units, people and records first.

## Default roles against resources

Each cell is `read / write`. The default roles are built with `every(read, write, overrides)`, which sets all eight resources to the same read and write scope, then replaces any resource named in the overrides.

| Role (key) | people | work | decisions | projects | commercial | finance | performance | sources |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Super Administrator (`super_admin`) | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all |
| Board Member (`board_member`) | all / none | all / none | all / none | all / none | all / none | all / none | all / none | all / none |
| Group CEO (`group_ceo`) | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all |
| CEO (`ceo`) | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all |
| Managing Director (`managing_director`) | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all |
| Executive Management (`executive`) | all / all | all / all | all / all | all / all | all / all | all / all | all / all | all / all |
| Head of Department (`head_of_department`) | all / none | department / department | department / department | department / department | department / department | department / department | department / department | department / department |
| Regional Manager (`regional_manager`) | all / none | department / department | department / department | department / department | department / department | department / department | department / department | department / department |
| Project Manager (`project_manager`) | all / none | department / department | own / own | department / department | none / none | none / none | none / none | none / none |
| Team Leader (`team_leader`) | all / none | department / department | none / none | department / own | none / none | none / none | department / none | none / none |
| Employee (`employee`) | all / none | own / own | none / none | own / none | none / none | none / none | none / none | none / none |
| Auditor (`auditor`) | all / none | all / none | all / none | all / none | all / none | all / none | all / none | all / none |
| External Consultant (`consultant`) | none / none | own / own | none / none | own / none | none / none | none / none | none / none | none / none |
| Client or External Partner (`partner`) | none / none | none / none | none / none | own / none | none / none | none / none | none / none | none / none |

How the overrides apply:

- Head of Department and Regional Manager: `people` is replaced with `{ read: all, write: none }`, so only `people` differs from the `every` default.
- Project Manager: `people` all / none; `work` and `projects` department / department; `decisions` own / own.
- Team Leader: `people` all / none; `work` department / department; `projects` department read / own write; `performance` department read / none write.
- Employee: `people` all / none; `work` own / own; `projects` own read / none write.
- External Consultant: `work` own / own; `projects` own read / none write. `people` is not overridden, so it stays none / none.
- Client or External Partner: `work` none / none; `projects` own read / none write.

## Default roles against capabilities

| Role | members.manage | roles.manage | tenant.manage | audit.read | decisions.decide | data.export | data.import | ai.use |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Super Administrator | yes | yes | yes | yes | yes | yes | yes | yes |
| Board Member | no | no | no | no | no | no | no | yes |
| Group CEO | no | no | no | no | yes | yes | yes | yes |
| CEO | no | no | no | no | yes | yes | yes | yes |
| Managing Director | no | no | no | no | yes | yes | yes | yes |
| Executive Management | no | no | no | no | yes | yes | yes | yes |
| Head of Department | no | no | no | no | yes | no | no | yes |
| Regional Manager | no | no | no | no | yes | no | no | yes |
| Project Manager | no | no | no | no | no | no | no | yes |
| Team Leader | no | no | no | no | no | no | no | yes |
| Employee | no | no | no | no | no | no | no | yes |
| Auditor | no | no | no | yes | no | yes | no | no |
| External Consultant | no | no | no | no | no | no | no | no |
| Client or External Partner | no | no | no | no | no | no | no | no |

## Extra rules in `records.ts`

### Reassignment and the saved state

- The `owner` field is matched to a membership that is not removed (so suspended people keep their work) by display name, case-insensitively. If nothing matches, or `owner` is absent or blank, `owner_id` is stored as null.
- `department` is taken from the `department` field, or else from `businessArea`.
- A save is refused with 403 ("You can only save records assigned to you or your department.") unless the record as it will be saved is inside the actor's write scope. So:
  - `own`: the saved owner must be the actor.
  - `department`: the saved owner must be the actor, or the saved department must match one of the actor's units.
  - `all`: any owner or department.
- On an update, the existing record must also be inside the write scope.
- Because an absent `owner` stores null, an update that leaves out `owner` clears the existing owner.

### Decision authority

- This applies to the `decisions` collection only.
- The previous status is the status of the current record if it is not soft-deleted, otherwise `Pending`. The new status is the trimmed `status` field, or `Pending` if it is absent or blank.
- If the two differ and the actor lacks `decisions.decide`, the save is refused with 403 ("You do not have authority to decide this.").
- Creating a decision with any status other than `Pending` also needs `decisions.decide`.
- Comparison is exact, so `approved` and `Approved` count as different statuses.

### Hidden records

- On **write** to an existing record that is outside the write scope: if the actor cannot see it (outside the read scope, or soft-deleted), the response is 404 ("Record not found."). If it is visible, the response is 403 ("You cannot change this record.").
- On **delete**, the same split applies: not visible gives 404; visible but not writable gives 403.
- A soft-deleted record that the actor can write is not treated as hidden, and a save to its id restores it (`deleted_at` is cleared and `version` increases).
- The 409 version check (when `expectedVersion` is given) runs after the scope checks, so it only reaches records the actor can see.

### Other limits

- An unknown `collection` is refused with 400.
- Record id: trimmed; if blank, a new UUID is generated. Ids over 200 characters are refused with 400.
- The stored JSON must be at most 64 KB, otherwise 400.
- `saveMany` accepts at most 5,000 items per call and runs them in one transaction, so a single failure cancels the whole batch. It does not take an `expectedVersion`.
- Deletion is a soft delete. Deleting a decision that is no longer `Pending` needs `decisions.decide`.
