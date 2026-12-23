-- Titan Brief foundation: identity, tenancy, roles, shared records, audit, notifications, jobs.
-- Requests run as the restricted role titan_app, so row-level security applies to every query.
-- Only migrations, sign-in and the background worker use the owning connection.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'titan_app') then
    create role titan_app nologin;
  end if;
end $$;
do $$ begin execute format('grant titan_app to %I', current_user); end $$;
grant usage on schema public to titan_app;

-- ---------- Identity (managed by the auth library; never granted to titan_app) ----------
create table auth_user (
  id text primary key, name text not null, email text not null unique,
  email_verified boolean not null default false, image text, two_factor_enabled boolean default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table auth_session (
  id text primary key, expires_at timestamptz not null, token text not null unique,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  ip_address text, user_agent text, user_id text not null references auth_user(id) on delete cascade
);
create index auth_session_user on auth_session(user_id);
create table auth_account (
  id text primary key, account_id text not null, provider_id text not null,
  user_id text not null references auth_user(id) on delete cascade,
  access_token text, refresh_token text, id_token text, access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz, scope text, password text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index auth_account_user on auth_account(user_id);
create table auth_verification (
  id text primary key, identifier text not null, value text not null, expires_at timestamptz not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index auth_verification_identifier on auth_verification(identifier);
create table auth_two_factor (
  id text primary key, secret text not null, backup_codes text not null,
  user_id text not null references auth_user(id) on delete cascade,
  verified boolean default false, failed_verification_count integer default 0, locked_until timestamptz
);
create index auth_two_factor_user on auth_two_factor(user_id);
create table auth_rate_limit (id text primary key, key text not null unique, count integer not null, last_request bigint not null);

-- ---------- Tenancy ----------
create table tenant (
  id text primary key default gen_random_uuid()::text,
  name text not null check (length(name) between 1 and 200),
  currency text not null default 'ZMW', timezone text not null default 'Africa/Lusaka',
  require_mfa boolean not null default false, settings jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table org_unit (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  parent_id text, name text not null,
  type text not null check (type in ('group','subsidiary','country','region','branch','business_unit','department','team','cost_centre')),
  primary key (tenant_id, id),
  foreign key (tenant_id, parent_id) references org_unit(tenant_id, id),
  check (parent_id is distinct from id)
);
create table role (
  tenant_id text not null references tenant(id) on delete cascade, key text not null, name text not null,
  permissions jsonb not null, is_system boolean not null default false, primary key (tenant_id, key)
);
create table membership (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  user_id text references auth_user(id) on delete set null,
  display_name text not null, email text not null, job_title text not null default '',
  role_key text not null, org_unit_id text, manager_id text,
  status text not null default 'active' check (status in ('active','suspended','removed')),
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  foreign key (tenant_id, role_key) references role(tenant_id, key),
  foreign key (tenant_id, org_unit_id) references org_unit(tenant_id, id),
  foreign key (tenant_id, manager_id) references membership(tenant_id, id),
  check (manager_id is distinct from id)
);
create unique index membership_user on membership(tenant_id, user_id) where user_id is not null and status <> 'removed';
-- Work is assigned by display name in the existing screens, so names must identify one person.
create unique index membership_name on membership(tenant_id, lower(display_name)) where status <> 'removed';
create unique index membership_email on membership(tenant_id, lower(email)) where status <> 'removed';
create index membership_by_user on membership(user_id);
create table invitation (
  id text primary key default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  email text not null, display_name text not null, role_key text not null, org_unit_id text,
  token_hash text not null unique, invited_by text, expires_at timestamptz not null, accepted_at timestamptz,
  created_at timestamptz not null default now(), foreign key (tenant_id, role_key) references role(tenant_id, key)
);

-- ---------- Shared business records ----------
create table record (
  tenant_id text not null references tenant(id) on delete cascade,
  collection text not null, id text not null, data jsonb not null,
  owner_id text, department text, version integer not null default 1,
  created_by text, updated_by text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (tenant_id, collection, id),
  foreign key (tenant_id, owner_id) references membership(tenant_id, id)
);
create index record_live on record(tenant_id, collection) where deleted_at is null;
create index record_owner on record(tenant_id, owner_id) where deleted_at is null;
create table member_state (
  tenant_id text not null, membership_id text not null, key text not null, value jsonb not null,
  updated_at timestamptz not null default now(), primary key (tenant_id, membership_id, key),
  foreign key (tenant_id, membership_id) references membership(tenant_id, id) on delete cascade
);

-- ---------- Audit (append-only) ----------
create table audit_log (
  id bigint generated always as identity primary key, tenant_id text not null,
  actor_id text, action text not null, entity text not null, entity_id text,
  before jsonb, after jsonb, at timestamptz not null default now()
);
create index audit_tenant on audit_log(tenant_id, id desc);
create function audit_immutable() returns trigger language plpgsql as $$
begin raise exception 'audit_log is append-only'; end $$;
create trigger audit_no_change before update or delete on audit_log for each row execute function audit_immutable();
create trigger audit_no_truncate before truncate on audit_log for each statement execute function audit_immutable();

-- Written by trigger so that no code path can change these tables without leaving a trace.
create function audit_row() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare o jsonb; n jsonb; r jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old) - 'token_hash'; end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new) - 'token_hash'; end if;
  r := coalesce(n, o);
  insert into audit_log(tenant_id, actor_id, action, entity, entity_id, before, after)
  values (coalesce(r->>'tenant_id', r->>'id'), nullif(current_setting('app.actor_id', true), ''), lower(tg_op),
          case when tg_table_name = 'record' then 'record:' || (r->>'collection') else tg_table_name end,
          coalesce(r->>'id', r->>'key'), o, n);
  return null;
end $$;
create trigger audit_tenant_row after insert or update on tenant for each row execute function audit_row();
create trigger audit_org_unit after insert or update or delete on org_unit for each row execute function audit_row();
create trigger audit_role after insert or update or delete on role for each row execute function audit_row();
create trigger audit_membership after insert or update or delete on membership for each row execute function audit_row();
create trigger audit_invitation after insert or update or delete on invitation for each row execute function audit_row();
create trigger audit_record after insert or update or delete on record for each row execute function audit_row();

-- ---------- Notifications and background jobs ----------
create table notification (
  id text primary key default gen_random_uuid()::text, tenant_id text not null, membership_id text not null,
  kind text not null, title text not null, body text not null default '', link text, dedupe_key text not null,
  read_at timestamptz, created_at timestamptz not null default now(),
  foreign key (tenant_id, membership_id) references membership(tenant_id, id) on delete cascade,
  unique (tenant_id, membership_id, dedupe_key)
);
create index notification_inbox on notification(tenant_id, membership_id, created_at desc);
create table job (
  id text primary key default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  type text not null, payload jsonb not null default '{}', dedupe_key text not null,
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  attempts integer not null default 0, max_attempts integer not null default 5,
  run_at timestamptz not null default now(), locked_until timestamptz, last_error text,
  created_at timestamptz not null default now(), finished_at timestamptz, unique (tenant_id, dedupe_key)
);
create index job_due on job(run_at) where status in ('queued','running');

-- ---------- Row-level security ----------
do $$ declare t text; begin
  foreach t in array array['org_unit','role','membership','invitation','record','member_state','audit_log','notification','job'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I to titan_app
      using (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))
      with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))', t);
  end loop;
end $$;
alter table tenant enable row level security;
create policy tenant_isolation on tenant to titan_app
  using (id = nullif(current_setting('app.tenant_id', true), ''))
  with check (id = nullif(current_setting('app.tenant_id', true), ''));

-- Records are soft-deleted, so titan_app has no delete right on them.
grant select, update on tenant to titan_app;
grant select, insert, update on record, membership, invitation, notification to titan_app;
grant select, insert, update, delete on org_unit, role, member_state to titan_app;
-- Audit rows come only from the trigger, so request code cannot write false entries.
grant select on audit_log to titan_app;
grant insert on job to titan_app;
