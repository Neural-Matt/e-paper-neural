-- Access follows a department's name, so every saved name must be the official one.
-- Other names a department goes by, such as "Ops", are kept here and swapped for it on saving.
create table department_alias (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade, alias text not null, org_unit_id text not null, created_at timestamptz not null default now(),
  primary key (tenant_id, id), unique (tenant_id, alias), foreign key (tenant_id, org_unit_id) references org_unit(tenant_id, id) on delete cascade
);
alter table department_alias enable row level security;
create policy tenant_isolation on department_alias to titan_app
  using (tenant_id = nullif(current_setting('app.tenant_id', true), ''))
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), ''));
grant select, insert, update, delete on department_alias to titan_app;
create trigger audit_department_alias after insert or update or delete on department_alias for each row execute function audit_row();

create function plain_name(value text) returns text language sql immutable as $$ select lower(regexp_replace(btrim(value), '\s+', ' ', 'g')) $$;
-- A real department always wins over another department's old or short name.
create function official_department(tenant text, value text) returns text language sql stable as $$
  select coalesce(
    (select o.name from org_unit o where o.tenant_id = tenant and plain_name(o.name) = plain_name(value) order by (o.name = value) desc, o.name limit 1),
    (select o.name from department_alias a join org_unit o on o.tenant_id = a.tenant_id and o.id = a.org_unit_id where a.tenant_id = tenant and a.alias = plain_name(value)),
    nullif(btrim(value), ''))
$$;
create function set_department() returns trigger language plpgsql as $$
begin
  new.department := official_department(new.tenant_id, new.department);
  return new;
end $$;
create function set_record_department() returns trigger language plpgsql as $$
declare k text;
begin
  new.department := official_department(new.tenant_id, new.department);
  foreach k in array array['department', 'businessArea'] loop
    if jsonb_typeof(new.data->k) = 'string' and btrim(new.data->>k) <> '' then
      new.data := jsonb_set(new.data, array[k], to_jsonb(official_department(new.tenant_id, new.data->>k)));
    end if;
  end loop;
  return new;
end $$;
create trigger set_department before insert or update on record for each row execute function set_record_department();
do $$
declare t text;
begin
  foreach t in array array['flag','update_entry','kpi','scorecard','contract','strategy_item','brief_schedule'] loop
    execute format('create trigger set_department before insert or update of department on %I for each row execute function set_department()', t);
  end loop;
end $$;

-- Building workflows no longer shows other people's requests. Seeing them all is a permission of its own.
update role set permissions = jsonb_set(permissions, '{capabilities}', permissions->'capabilities' || '["requests.view_all"]'::jsonb)
  where key in ('super_admin', 'group_ceo', 'ceo') and permissions->'capabilities' ? 'workflows.manage' and not permissions->'capabilities' ? 'requests.view_all';
update role set permissions = jsonb_set(permissions, '{capabilities}', permissions->'capabilities' || '["members.assign"]'::jsonb)
  where key = 'super_admin' and not permissions->'capabilities' ? 'members.assign';
-- Runs accounts without seeing the business behind them.
insert into role(tenant_id, key, name, permissions, is_system)
  select id, 'it_admin', 'IT Administrator', '{"resources":{"people":{"read":"all","write":"none"},"work":{"read":"own","write":"own"},"decisions":{"read":"none","write":"none"},"projects":{"read":"none","write":"none"},"commercial":{"read":"none","write":"none"},"finance":{"read":"none","write":"none"},"performance":{"read":"none","write":"none"},"sources":{"read":"none","write":"none"},"issues":{"read":"own","write":"own"}},"capabilities":["members.manage","members.assign","audit.read"]}'::jsonb, true
  from tenant on conflict do nothing;
