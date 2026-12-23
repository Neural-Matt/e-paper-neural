# Database

This document describes the schema in `db/migrations/0001_foundation.sql`, the only migration in `db/migrations`. The row-level security and audit behaviour it describes is also set in that file. `src/server/tenancy.ts` and `src/server/records.ts` are referred to where they set the tenant or write rows.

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
  - `(tenant_id, user_id)` where `user_id` is not null. This index does **not** filter on `status`, so a removed membership still holds its user.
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
