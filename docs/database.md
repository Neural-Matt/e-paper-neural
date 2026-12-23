# Database

This document describes the schema in `db/migrations`. The first sections cover `0001_foundation.sql`, including row-level security and audit. [Later tables](#tables-added-after-0001) covers `0002` to `0009`. `src/server/tenancy.ts` and `src/server/records.ts` are referred to where they set the tenant or write rows.

## Entity relationships

Foreign keys only. Composite keys are shown by the table they point to. `audit_log` has no foreign keys.

```mermaid
erDiagram
    auth_user ||--o{ auth_session : "has"
    auth_user ||--o{ auth_account : "has"
    auth_user ||--o{ auth_two_factor : "has"
    auth_user |o--o{ membership : "signs in as"
    tenant ||--o{ org_unit : "contains"
    org_unit |o--o{ org_unit : "parent of"
    tenant ||--o{ role : "defines"
    tenant ||--o{ membership : "has"
    tenant ||--o{ invitation : "has"
    tenant ||--o{ record : "has"
    tenant ||--o{ job : "has"
    role ||--o{ membership : "assigned as"
    role ||--o{ invitation : "offered as"
    org_unit |o--o{ membership : "places"
    membership |o--o{ membership : "manages"
    membership |o--o{ record : "owns"
    membership ||--o{ member_state : "has"
    membership ||--o{ notification : "receives"
```

## Tables

### Identity (`auth_*`)

Managed by the authentication library. The migration creates them; `titan_app` has no grants on them.

- **`auth_user`**: one row per person who can sign in. `email` is unique. `two_factor_enabled` defaults to false.
- **`auth_session`**: sessions. `token` is unique. Deleted with the user.
- **`auth_account`**: provider accounts and stored credentials (`password`, tokens). Deleted with the user.
- **`auth_verification`**: one-time verification values, indexed by `identifier`. No foreign key.
- **`auth_two_factor`**: two-factor secret, backup codes and lock state. Deleted with the user.
- **`auth_rate_limit`**: request counters. `key` is unique. No foreign key.

### `tenant`

An organisation. Its own id is the tenant key used everywhere else.

- Columns: `id` (text, default `gen_random_uuid()`), `name`, `currency` (default `ZMW`), `timezone` (default `Africa/Lusaka`), `require_mfa` (default false), `settings` (jsonb, default `{}`), `created_at`.
- Constraint: `name` must be 1 to 200 characters. No uniqueness on the name.

### `org_unit`

Units in the organisation tree. Used for `department` scope.

- Key: `(tenant_id, id)`. `tenant_id` references `tenant` with cascade delete.
- `parent_id` references `org_unit` in the same tenant. A unit cannot be its own parent.
- `type` must be one of: `group`, `subsidiary`, `country`, `region`, `branch`, `business_unit`, `department`, `team`, `cost_centre`.

### `role`

A named set of permissions for a tenant. The JSON in `permissions` has the shape of `PermissionSet` in `permissions.ts`.

- Key: `(tenant_id, key)`. `is_system` (default false) marks the copies of the default roles that `createTenant` inserts with `is_system = true`.
- The migration does not stop changes to rows where `is_system` is true (see the grants below).

### `membership`

A person's place in one tenant. A user can have one membership per tenant, and a membership may have no linked sign-in account.

- Key: `(tenant_id, id)`. `user_id` references `auth_user` with `on delete set null`.
- `display_name`, `email`, `job_title` (default empty), `role_key`, `org_unit_id`, `manager_id` (self-reference), `status` (`active`, `suspended` or `removed`, default `active`), `created_at`.
- Foreign keys: `(tenant_id, role_key)` to `role`; `(tenant_id, org_unit_id)` to `org_unit`; `(tenant_id, manager_id)` to `membership`. A membership cannot be its own manager.
- Unique indexes:
  - `(tenant_id, user_id)` where `user_id` is not null and `status <> 'removed'`.
  - `(tenant_id, lower(display_name))` where `status <> 'removed'`.
  - `(tenant_id, lower(email))` where `status <> 'removed'`.

### `invitation`

An invitation to join a tenant. Only a hash of the token is stored.

- `token_hash` is unique. `email`, `display_name`, `role_key` (foreign key to `role`), `org_unit_id` (no foreign key), `invited_by` (text, no foreign key), `expires_at`, `accepted_at`, `created_at`.

### `record`

Shared business records. The collection and id together identify a row; the content is in `data`.

- Key: `(tenant_id, collection, id)`.
- `data` (jsonb), `owner_id` (foreign key to `membership` in the same tenant), `department` (text, matched by name against org unit names), `version` (default 1, increased on each change), `created_by`, `updated_by`, `created_at`, `updated_at`.
- `deleted_at` marks a soft delete. Partial indexes cover live rows by collection and by owner.

### `member_state`

Per-member key/value state.

- Key: `(tenant_id, membership_id, key)`. `value` is jsonb. Deleted with the membership.

### `audit_log`

Append-only history of changes. See the audit section below.

- `id` is a `generated always as identity` bigint primary key. `tenant_id` is not null. There are no foreign keys.
- Index: `(tenant_id, id desc)`.

### `notification`

Messages for a membership.

- `kind`, `title`, `body` (default empty), `link`, `dedupe_key`, `read_at`, `created_at`.
- Unique: `(tenant_id, membership_id, dedupe_key)`. Deleted with the membership.
- Index: `(tenant_id, membership_id, created_at desc)`.

### `job`

Background jobs.

- `type`, `payload` (jsonb, default `{}`), `dedupe_key`, `status` (`queued`, `running`, `done` or `failed`; default `queued`), `attempts` (default 0), `max_attempts` (default 5), `run_at`, `locked_until`, `last_error`, `created_at`, `finished_at`.
- Unique: `(tenant_id, dedupe_key)`. Partial index on `run_at` for `queued` and `running` jobs.

## Row-level security

**Which tables have it.** RLS is enabled on `org_unit`, `role`, `membership`, `invitation`, `record`, `member_state`, `audit_log`, `notification`, `job`, and `tenant`. The `auth_*` tables do not have RLS enabled.

**Policies.** Each of these tables has a policy named `tenant_isolation`, applied to `titan_app` only, for both `USING` and `WITH CHECK`:

- On `tenant`: `id = nullif(current_setting('app.tenant_id', true), '')`.
- On all other tables: `tenant_id = nullif(current_setting('app.tenant_id', true), '')`.

If the setting is unset or empty, the expression is null and no rows match.

**How the tenant is set.** `withTenant` in `src/server/tenancy.ts` runs each request inside a transaction. It:

1. calls `set_config('app.tenant_id', <tenant>, true)` and `set_config('app.actor_id', <membership or empty>, true)`. The `true` makes both transaction-local;
2. runs `set local role titan_app`;
3. runs the work.

The migration does not use `FORCE ROW LEVEL SECURITY`, so the table owner is not subject to these policies. Code that runs on the owning connection, rather than through `withTenant`, is not limited by them.

**What `titan_app` is granted.** The migration grants `usage` on schema `public`, then:

| Table | Privileges for `titan_app` |
| --- | --- |
| `auth_*` (all six) | none |
| `tenant` | select, update |
| `org_unit` | select, insert, update, delete |
| `role` | select, insert, update, delete |
| `membership` | select, insert, update (no delete) |
| `invitation` | select, insert, update |
| `record` | select, insert, update (no delete; records are soft-deleted) |
| `member_state` | select, insert, update, delete |
| `audit_log` | select only |
| `notification` | select, insert, update |
| `job` | insert only |

Request code cannot insert into `audit_log`. Rows come only from the audit trigger, which runs as the function owner (see below).

## Audit

**Append-only.** `audit_log` has two triggers that raise the exception `audit_log is append-only`:

- `audit_no_change`: before each row is updated or deleted. A statement that matches no rows does not fire it.
- `audit_no_truncate`: before each `TRUNCATE`, once per statement.

These triggers apply to every role that uses the table. The migration gives `titan_app` no update, delete or truncate privilege on `audit_log` either. It does not stop a role from disabling or dropping the triggers.

**Which tables are audited.** `audit_row()` runs after each of these changes:

| Table | Events recorded |
| --- | --- |
| `tenant` | insert, update |
| `org_unit` | insert, update, delete |
| `role` | insert, update, delete |
| `membership` | insert, update, delete |
| `invitation` | insert, update, delete |
| `record` | insert, update, delete |

`auth_*`, `member_state`, `notification`, `job` and `audit_log` itself are not audited.

**What is recorded.** Each entry has:

- `tenant_id`: the row's `tenant_id`, or its `id` for the `tenant` table.
- `actor_id`: the `app.actor_id` setting, or null if it is empty. `createTenant` does not set this, so its entries have no actor.
- `action`: `insert`, `update` or `delete`.
- `entity`: `record:<collection>` for `record` rows, otherwise the table name.
- `entity_id`: the row's `id`, or its `key` for `role`.
- `before` and `after`: the whole row as JSON, with `token_hash` removed. `before` is empty on insert and `after` is empty on delete.
- `at`: the time the entry was written (`now()`).

Soft deletes of records are changes to `deleted_at`, so they are recorded as `update`, not `delete`.

`audit_row()` is `SECURITY DEFINER` with a fixed `search_path`, so the insert runs as the function owner, not as `titan_app`.

## Tables added after 0001

| Migration | Adds |
| --- | --- |
| `0002_administration.sql` | A unique index on unit names (`tenant_id, lower(name)`) and an index for audit entries. No tables. |
| `0003_accountability.sql` | Commitments, history, issues, numbering. Columns on `org_unit`, `record` and `notification`. |
| `0004_communication.sql` | Conversations, announcements, regular updates. |
| `0005_performance.sql` | Trackers, KPIs, scorecards, contracts. |
| `0006_execution.sql` | Workflows, approvals, delegation. |
| `0007_knowledge.sql` | Meetings, strategy, files, documents. Version numbers on `kpi` and `scorecard`. |
| `0008_intelligence.sql` | Briefs, scenarios, connections. |
| `0009_operations.sql` | Export log and scheduler heartbeat. |

Every table below is keyed by tenant and has row-level security, except `heartbeat`.

New columns: `org_unit.head_id`; `record.participants` (text array, indexed); `notification.category`, `critical`, `private`, `meta`, `acknowledged_at`, `archived_at`, `snoozed_until`.

### Accountability

```mermaid
erDiagram
    record ||--o| commitment : "has facts in"
    membership ||--o{ flag : "reports, owns, escalates"
```

| Table | Holds |
| --- | --- |
| `counter` | The next reference number for each kind. |
| `commitment` | Server-set facts about an action: reference, state, assigner, dates, approver, contributors, dependencies, recurrence. |
| `record_event` | The history of an item. Updates and deletes are blocked by trigger. |
| `flag` | Issues: reference, category, severity, confidential flag, named people, owner, deadlines, status. |

### Communication

```mermaid
erDiagram
    conversation ||--o{ conversation_member : "has"
    conversation ||--o{ message : "contains"
    message |o--o{ message : "replies to"
    message ||--o{ message_version : "earlier text"
    message ||--o{ message_link : "became"
    message ||--o{ message_bookmark : "saved by"
    announcement ||--o{ announcement_receipt : "read by"
    update_template ||--o{ update_entry : "produces"
    membership ||--o{ update_entry : "writes"
```

| Table | Holds |
| --- | --- |
| `conversation` | Direct, group, channel or record discussion. |
| `conversation_member` | Who is in it, what they have read. |
| `message` | Text, mentions, pinned, edited and deleted times. A deleted message keeps its text in the database. |
| `message_version` | Text before an edit. |
| `message_link` | Work created from a message. |
| `message_bookmark` | Saved messages. |
| `announcement` | Notice, audience, publish and expiry times. |
| `announcement_receipt` | Read and confirmed times. |
| `update_template` | What to report, how often, and who must. |
| `update_entry` | One person's report for one period. |

### Performance and contracts

```mermaid
erDiagram
    tracker ||--o{ tracker_access : "shared with"
    tracker ||--o{ tracker_row : "has"
    tracker |o--o{ kpi : "may feed"
    kpi ||--o{ kpi_reading : "has"
    contract ||--o{ contract_period : "monthly"
    contract ||--o{ contract_pack : "client copies"
```

| Table | Holds |
| --- | --- |
| `tracker` | Columns, charts, colour rules, audience. |
| `tracker_access` | Named people and their level. |
| `tracker_row` | Row data, version, soft delete. |
| `kpi` | Definition, target, warning limit, owner, validator, frequency. |
| `kpi_reading` | One figure per KPI and period, with the target at the time. |
| `scorecard` | Weighted KPIs. One may be marked as company health. |
| `contract` | Terms, dates, value, obligations, client users. |
| `contract_period` | Delivery, verification, money and sign-off for a month. |
| `contract_pack` | A fixed copy shown to a client. |

### Workflows

```mermaid
erDiagram
    workflow ||--o{ workflow_run : "starts"
    workflow_run ||--o{ approval : "needs"
    membership ||--o{ approval : "decides"
    membership ||--o{ delegation : "hands over and receives"
```

| Table | Holds |
| --- | --- |
| `workflow` | Questions, trigger, steps and owner. |
| `workflow_run` | One request, with a copy of the questions and steps. |
| `approval` | One approver's decision for one step and round. |
| `delegation` | Hand-over of approvals, with dates and limits. |

### Meetings and strategy

```mermaid
erDiagram
    meeting ||--o{ meeting_member : "invites"
    meeting ||--o{ meeting_outcome : "produces"
    strategy_item |o--o{ strategy_item : "parent of"
```

| Table | Holds |
| --- | --- |
| `meeting` | Time, agenda, notes, transcript, minutes status. |
| `meeting_member` | Attendance and transcript consent. |
| `meeting_outcome` | Decisions and actions, and whether they were carried out. |
| `strategy_item` | Vision down to milestones, risks and benefits. |

### Documents and files

```mermaid
erDiagram
    document ||--o{ document_version : "has"
    document ||--o{ document_section : "approved text"
    document ||--o{ document_receipt : "confirmed by"
```

| Table | Holds |
| --- | --- |
| `file` | File name, type, size, SHA-256 and the content (`bytea`). Linked to an item by `collection` and `record_id`, with no foreign key. |
| `document` | Title, kind, classification, audience, dates. |
| `document_version` | Text and approval status of each version. |
| `document_section` | Approved text split at headings, with a search index. |
| `document_receipt` | Who confirmed reading which version. |

### Briefs, scenarios, connections and operations

```mermaid
erDiagram
    brief_schedule ||--o{ brief_edition : "produces"
    tracker ||--o{ connector : "is fed by"
    connector ||--o{ connector_run : "log"
    membership ||--o{ scenario : "owns"
    membership ||--o{ data_export : "made"
```

| Table | Holds |
| --- | --- |
| `brief_schedule` | When to build a brief, for whom, and its sections. |
| `brief_edition` | One person's brief for one period. |
| `scenario` | A what-if model. |
| `connector` | A data connection. The access key is stored encrypted; the incoming token is stored as a hash. |
| `connector_run` | The result of each run. |
| `data_export` | Who exported what, and how many rows. |
| `heartbeat` | When the scheduler last finished. Holds no organisation data. |

## Grants for the later tables

`titan_app` has `select`, `insert` and `update` on the later tables, with these differences.

| Table | Difference |
| --- | --- |
| `record_event`, `message_version`, `message_link`, `data_export` | select and insert only |
| `message_bookmark` | select, insert, delete |
| `conversation_member`, `tracker_access`, `scorecard`, `meeting_member`, `document_section`, `scenario`, `connector`, `connector_run` | also delete |

## Audit of the later tables

| Audited | Not audited |
| --- | --- |
| `commitment`, `flag`, `announcement`, `update_template`, `tracker`, `tracker_row`, `kpi`, `kpi_reading`, `scorecard`, `contract`, `contract_period`, `contract_pack`, `workflow`, `workflow_run`, `approval`, `delegation`, `meeting_outcome`, `strategy_item`, `brief_schedule`, `data_export` | Messages, conversations, meetings, documents, files, brief editions, scenarios, connections and the other tables not listed |

- For confidential issues, the audit entry leaves out the title, description, people and other details, and has no actor.
- Meeting notes, document text and file contents are deliberately not in the audit log.
- `kpi_reading` and `contract_period` entries are filed under the KPI or contract they belong to.

## Department names (0010)
`department_alias` holds other names a department goes by. Triggers on `record`, `flag`, `update_entry`, `kpi`, `scorecard`, `contract`, `strategy_item` and `brief_schedule` replace any known spelling, short name or old name with the official one on saving.
