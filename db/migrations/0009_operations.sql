-- Who downloaded what, and proof that the scheduler is running.
create table data_export (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade, member_id text not null, name text not null, row_count integer not null, created_at timestamptz not null default now(),
  primary key (tenant_id, id), foreign key (tenant_id, member_id) references membership(tenant_id, id)
);
alter table data_export enable row level security;
create policy tenant_isolation on data_export to titan_app
  using (tenant_id = nullif(current_setting('app.tenant_id', true), ''))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), ''));
grant select, insert on data_export to titan_app;
create trigger audit_data_export after insert on data_export for each row execute function audit_row();
-- Holds no organisation's data, and is used only outside an organisation's context.
create table heartbeat (name text primary key, at timestamptz not null, detail jsonb not null default '{}');
