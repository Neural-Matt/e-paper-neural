-- Phase 3: trackers, KPI library, scorecards and contracts.

create table tracker (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  name text not null, description text not null default '', unit_id text, audience text not null default 'private' check (audience in ('private','unit','everyone')),
  audience_edits boolean not null default false, fields jsonb not null, widgets jsonb not null default '[]', rules jsonb not null default '[]', key_field text,
  created_by text not null, archived_at timestamptz, version integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (tenant_id, id), foreign key (tenant_id, unit_id) references org_unit(tenant_id, id), foreign key (tenant_id, created_by) references membership(tenant_id, id)
);
create table tracker_access (
  tenant_id text not null, tracker_id text not null, membership_id text not null, level text not null check (level in ('view','edit','manage')),
  primary key (tenant_id, tracker_id, membership_id), foreign key (tenant_id, tracker_id) references tracker(tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references membership(tenant_id, id) on delete cascade
);
create table tracker_row (
  id text not null default gen_random_uuid()::text, tenant_id text not null, tracker_id text not null, position bigint generated always as identity,
  data jsonb not null, version integer not null default 1, created_by text, updated_by text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (tenant_id, id), foreign key (tenant_id, tracker_id) references tracker(tenant_id, id) on delete cascade
);
create index tracker_rows on tracker_row(tenant_id, tracker_id, position) where deleted_at is null;

create table kpi (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  name text not null, definition text not null default '', formula text not null default '', unit text not null default '', source text not null default '',
  owner_id text, department text, validator_id text, frequency text not null check (frequency in ('daily','weekly','monthly','quarterly','annual')),
  direction text not null check (direction in ('higher','lower')), target double precision not null, amber double precision not null, weight double precision not null default 1 check (weight > 0),
  tracker_id text, tracker_measure jsonb, active boolean not null default true, created_by text, created_at timestamptz not null default now(),
  primary key (tenant_id, id), foreign key (tenant_id, owner_id) references membership(tenant_id, id), foreign key (tenant_id, validator_id) references membership(tenant_id, id),
  foreign key (tenant_id, tracker_id) references tracker(tenant_id, id)
);
create unique index kpi_name on kpi(tenant_id, lower(name), coalesce(department, '')) where active;
create table kpi_reading (
  tenant_id text not null, kpi_id text not null, period text not null, value double precision not null, target double precision not null, amber double precision not null,
  note text not null default '', evidence text not null default '', origin text not null default 'manual' check (origin in ('manual','tracker')),
  entered_by text, entered_at timestamptz not null default now(), validated_by text, validated_at timestamptz,
  primary key (tenant_id, kpi_id, period), foreign key (tenant_id, kpi_id) references kpi(tenant_id, id) on delete cascade
);
create table scorecard (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  name text not null, subject text not null check (subject in ('individual','team','department','project','client','company')), department text, member_id text,
  items jsonb not null, is_health boolean not null default false, created_by text, created_at timestamptz not null default now(), primary key (tenant_id, id)
);
create unique index scorecard_health on scorecard(tenant_id) where is_health;

create table contract (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  ref text not null, client text not null, title text not null, currency text not null, value numeric(18,2), fee_type text not null default 'fixed' check (fee_type in ('fixed','variable','mixed')),
  start_date text not null, end_date text not null, notice_days integer not null default 90, terms text not null default '', penalties text not null default '', resources text not null default '', disputes text not null default '',
  obligations jsonb not null default '[]', kpi_ids text[] not null default '{}', owner_id text, department text, status text not null default 'active' check (status in ('draft','active','ended','terminated')),
  portal_members text[] not null default '{}', version integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (tenant_id, id), unique (tenant_id, ref), foreign key (tenant_id, owner_id) references membership(tenant_id, id)
);
create table contract_period (
  tenant_id text not null, contract_id text not null, period text not null,
  entitled numeric(18,2), delivered double precision, delivery_note text not null default '', delivered_by text, verified_by text, verified_at timestamptz,
  earned numeric(18,2), deductions numeric(18,2) not null default 0, invoice_ref text not null default '', invoiced numeric(18,2), invoice_due text, paid numeric(18,2), reconciled_by text, reconciled_at timestamptz, note text not null default '',
  updated_by text, updated_at timestamptz not null default now(),
  primary key (tenant_id, contract_id, period), foreign key (tenant_id, contract_id) references contract(tenant_id, id) on delete cascade
);
-- What an outside client may see: a fixed copy, approved by a person. Nothing else reaches them.
create table contract_pack (
  id text not null default gen_random_uuid()::text, tenant_id text not null, contract_id text not null, title text not null, content jsonb not null,
  created_by text not null, created_at timestamptz not null default now(), published_by text, published_at timestamptz, withdrawn_at timestamptz,
  primary key (tenant_id, id), foreign key (tenant_id, contract_id) references contract(tenant_id, id) on delete cascade
);

do $$ declare t text; begin
  foreach t in array array['tracker','tracker_row','tracker_access','kpi','kpi_reading','scorecard','contract','contract_period','contract_pack'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I to titan_app
      using (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))
      with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))', t);
    execute format('grant select, insert, update on %I to titan_app', t);
  end loop;
  foreach t in array array['tracker','tracker_row','kpi','scorecard','contract','contract_pack'] loop
    execute format('create trigger audit_%s after insert or update or delete on %I for each row execute function audit_row()', t, t);
  end loop;
end $$;
grant delete on tracker_access, scorecard to titan_app;
-- Readings and contract figures have no id column of their own, so they are logged under the item they belong to.
create function audit_child_row() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into audit_log(tenant_id, actor_id, action, entity, entity_id, before, after)
  values (new.tenant_id, nullif(current_setting('app.actor_id', true), ''), lower(tg_op), tg_table_name, coalesce(to_jsonb(new)->>'kpi_id', to_jsonb(new)->>'contract_id'), case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
  return null;
end $$;
create trigger audit_kpi_reading after insert or update on kpi_reading for each row execute function audit_child_row();
create trigger audit_contract_period after insert or update on contract_period for each row execute function audit_child_row();
