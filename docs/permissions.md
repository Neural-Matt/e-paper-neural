# Permissions

This document explains how the permission model works: scopes, resources, and the rules applied to stored records and to administration. The code is `src/server/permissions.ts`, `src/server/tenancy.ts` and `src/server/records.ts`.

The role tables, the capabilities and the rules for each part of the product are in [roles-matrix.md](roles-matrix.md). They are not repeated here.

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
- `department` matching compares the record's department text with org unit **names**. The database swaps other spellings, linked short names and old names for the official name whenever a record is saved (`official_department`, migration 0010). Names it cannot match are listed under Administration, Departments. The actor's unit list comes from the org tree below the actor's own unit (`resolveActor`). An actor with no org unit has an empty list, so `department` gives them only their own records.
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
| `issues` | None. Issues have their own table (`flag`). |

## Capabilities

A capability is a right to do one thing, separate from scopes. There are 14: `members.manage`, `members.assign`, `roles.manage`, `tenant.manage`, `audit.read`, `decisions.decide`, `data.export`, `data.import`, `ai.use`, `issues.confidential`, `announcements.publish`, `updates.manage`, `workflows.manage`, `requests.view_all`. What each allows, and which roles hold it, is in [roles-matrix.md](roles-matrix.md#default-roles-and-capabilities).

`data.export` is checked by `POST /api/v1/exports`. See [roles-matrix.md](roles-matrix.md#exports) for what that does and does not prevent.

Record participants (the `participants` column) can read a record when their scope is `own` or `department`. Participation does not give write access.

## Administration rules

- Nobody can grant, or edit someone who holds, more access than they have themselves.
- Nobody can change their own role, department or status, or edit their own role. `super_admin` cannot be edited.
- At least one active person must keep `members.manage`, `roles.manage` and `tenant.manage`. Changes are serialised per organisation so simultaneous requests cannot break this.
- Names and email addresses in the administration data go only to people with `members.manage`.
- A role that has ever been used cannot be deleted. A department must be empty of units, people and records first.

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
- Saving or deleting an `actions` record also applies the commitment rules. See [roles-matrix.md](roles-matrix.md#commitments).
