-- Phase 4: workflows, approvals and delegation.

create table workflow (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  name text not null, description text not null default '', fields jsonb not null default '[]', amount_field text, currency text not null, trigger jsonb not null, steps jsonb not null,
  -- Automatic steps run with this person's current access, so a workflow can never do more than they can.
  owner_id text not null, active boolean not null default true, version integer not null default 1, created_at timestamptz not null default now(),
  primary key (tenant_id, id), foreign key (tenant_id, owner_id) references membership(tenant_id, id)
);
create table workflow_run (
  id text not null default gen_random_uuid()::text, tenant_id text not null, workflow_id text not null, ref text not null, name text not null, fields jsonb not null, steps jsonb not null,
  data jsonb not null, amount numeric(18,2), currency text not null, requester_id text, source_key text, step integer not null default 0, round integer not null default 1,
  status text not null default 'open' check (status in ('open','approved','done','rejected','returned','cancelled','needs_attention')), problem text not null default '',
  created_at timestamptz not null default now(), finished_at timestamptz,
  primary key (tenant_id, id), unique (tenant_id, ref), unique (tenant_id, workflow_id, source_key),
  foreign key (tenant_id, workflow_id) references workflow(tenant_id, id), foreign key (tenant_id, requester_id) references membership(tenant_id, id)
);
create table approval (
  id text not null default gen_random_uuid()::text, tenant_id text not null, run_id text not null, step integer not null, round integer not null, approver_id text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','returned','void')), note text not null default '',
  decided_by text, delegation_id text, decided_at timestamptz, due_at timestamptz, escalated_to text, created_at timestamptz not null default now(),
  primary key (tenant_id, id), unique (tenant_id, run_id, step, round, approver_id),
  foreign key (tenant_id, run_id) references workflow_run(tenant_id, id) on delete cascade, foreign key (tenant_id, approver_id) references membership(tenant_id, id)
);
create index approval_open on approval(tenant_id, approver_id) where status = 'pending';
create table delegation (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade, from_id text not null, to_id text not null,
  starts_on text not null, ends_on text not null, workflow_ids text[] not null default '{}', limit_amount numeric(18,2), currency text not null default '', reason text not null,
  revoked_at timestamptz, revoked_by text, created_at timestamptz not null default now(), check (ends_on >= starts_on), check (from_id <> to_id),
  primary key (tenant_id, id), foreign key (tenant_id, from_id) references membership(tenant_id, id), foreign key (tenant_id, to_id) references membership(tenant_id, id)
);

do $$ declare t text; begin
  foreach t in array array['workflow','workflow_run','approval','delegation'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I to titan_app
      using (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))
      with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))', t);
    execute format('grant select, insert, update on %I to titan_app', t);
    execute format('create trigger audit_%s after insert or update or delete on %I for each row execute function audit_row()', t, t);
  end loop;
end $$;
update role set permissions = jsonb_set(permissions, '{capabilities}', permissions->'capabilities' || '["workflows.manage"]'::jsonb)
  where permissions->'capabilities' ? 'updates.manage' and not permissions->'capabilities' ? 'workflows.manage';
