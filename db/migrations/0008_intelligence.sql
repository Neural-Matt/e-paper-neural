-- Phase 5: automatic briefs, scenarios and data connections.
create table brief_schedule (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade, name text not null, cadence text not null check (cadence in ('daily','weekly','monthly','quarterly','annual')),
  due_day integer not null default 1, send_time text not null default '06:30', recipients text[] not null, sections text[] not null default '{}', department text, active boolean not null default true, created_by text not null, created_at timestamptz not null default now(),
  primary key (tenant_id, id), foreign key (tenant_id, created_by) references membership(tenant_id, id)
);
create table brief_edition (
  id text not null default gen_random_uuid()::text, tenant_id text not null, schedule_id text not null, member_id text not null, period text not null, title text not null, content jsonb not null, shared_with text[] not null default '{}', created_at timestamptz not null default now(),
  primary key (tenant_id, id), unique (tenant_id, schedule_id, member_id, period), foreign key (tenant_id, schedule_id) references brief_schedule(tenant_id, id), foreign key (tenant_id, member_id) references membership(tenant_id, id)
);
create table scenario (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade, name text not null, model jsonb not null, owner_id text not null, shared boolean not null default false, version integer not null default 1, updated_at timestamptz not null default now(),
  primary key (tenant_id, id), foreign key (tenant_id, owner_id) references membership(tenant_id, id)
);
create table connector (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade, name text not null, kind text not null check (kind in ('pull','webhook')), url text not null default '', format text not null default 'json' check (format in ('json','csv')), rows_path text not null default '',
  auth_header text not null default '', secret text not null default '', tracker_id text not null, mapping jsonb not null, every_minutes integer not null default 1440 check (every_minutes >= 15), owner_id text not null, active boolean not null default true,
  status text not null default 'never run' check (status in ('never run','ok','partly','failed')), failures integer not null default 0, last_attempt timestamptz, last_success timestamptz, next_at timestamptz, created_at timestamptz not null default now(),
  primary key (tenant_id, id), unique (id), foreign key (tenant_id, tracker_id) references tracker(tenant_id, id), foreign key (tenant_id, owner_id) references membership(tenant_id, id)
);
create table connector_run (
  id bigint generated always as identity, tenant_id text not null, connector_id text not null, started_at timestamptz not null default now(), status text not null, message text not null default '', received integer not null default 0, created integer not null default 0, updated integer not null default 0, rejected integer not null default 0, problems jsonb not null default '[]', tracker_rows integer,
  primary key (tenant_id, id), foreign key (tenant_id, connector_id) references connector(tenant_id, id) on delete cascade
);
do $$ declare t text; begin
  foreach t in array array['brief_schedule','brief_edition','scenario','connector','connector_run'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I to titan_app
      using (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))
      with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))', t);
    execute format('grant select, insert, update on %I to titan_app', t);
  end loop;
end $$;
grant delete on scenario, connector, connector_run to titan_app;
create trigger audit_brief_schedule after insert or update or delete on brief_schedule for each row execute function audit_row();
