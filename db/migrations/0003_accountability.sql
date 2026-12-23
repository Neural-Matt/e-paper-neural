-- Phase 2: commitments, escalation, notifications by category, and issue flags.

alter table org_unit add column head_id text;
alter table org_unit add foreign key (tenant_id, head_id) references membership(tenant_id, id);
-- People other than the owner who may see a record: assigner, approver, contributors.
alter table record add column participants text[] not null default '{}';
create index record_participants on record using gin (participants);

create table counter (
  tenant_id text not null references tenant(id) on delete cascade, kind text not null, value integer not null, primary key (tenant_id, kind)
);

-- Facts about an action that only the server may set. The action itself stays in record.
create table commitment (
  tenant_id text not null, record_id text not null, collection text not null default 'actions' check (collection = 'actions'),
  ref text not null,
  state text not null check (state in ('draft','assigned','awaiting_acknowledgement','accepted','not_started','in_progress','on_track','at_risk','blocked',
    'pending_review','pending_approval','completed','verified_closed','reopened','cancelled','deferred')),
  assigned_by text, assigned_at timestamptz not null default now(), acknowledged_at timestamptz,
  original_due text, due_changes integer not null default 0,
  evidence_required boolean not null default false, approver_id text, escalate_to text,
  contributors text[] not null default '{}', depends_on text[] not null default '{}',
  recurrence text check (recurrence in ('daily','weekly','monthly','quarterly')), recurred boolean not null default false,
  submitted_at timestamptz, completed_at timestamptz, verified_at timestamptz, verified_by text,
  created_at timestamptz not null default now(),
  primary key (tenant_id, record_id), unique (tenant_id, ref),
  foreign key (tenant_id, collection, record_id) references record(tenant_id, collection, id) on delete cascade
);

-- The readable story of an item: who did what, and why. Never edited.
create table record_event (
  id bigint generated always as identity primary key, tenant_id text not null, collection text not null, record_id text not null,
  kind text not null, actor_id text, detail jsonb not null default '{}', at timestamptz not null default now()
);
create index record_event_item on record_event(tenant_id, collection, record_id, id);
create trigger record_event_no_change before update or delete on record_event for each row execute function audit_immutable();

create table flag (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  ref text not null, category text not null, severity text not null check (severity in ('P1','P2','P3','P4')),
  title text not null, description text not null default '', impact text not null default '', evidence text not null default '',
  confidential boolean not null default false, implicated text[] not null default '{}',
  related_collection text, related_id text, department text,
  reporter_id text not null, owner_id text, escalate_to text,
  status text not null default 'raised' check (status in ('raised','acknowledged','in_progress','resolved','closed','accepted')),
  corrective_action text not null default '', root_cause text not null default '', resolution text not null default '',
  target_date text, ack_due timestamptz not null, resolve_due timestamptz not null,
  acknowledged_at timestamptz, resolved_at timestamptz, closed_at timestamptz, closed_by text,
  version integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (tenant_id, id), unique (tenant_id, ref),
  foreign key (tenant_id, reporter_id) references membership(tenant_id, id),
  foreign key (tenant_id, owner_id) references membership(tenant_id, id),
  foreign key (tenant_id, escalate_to) references membership(tenant_id, id)
);
create index flag_open on flag(tenant_id, status);

alter table notification add column category text not null default 'tasks';
alter table notification add column critical boolean not null default false;
-- Private notifications never carry details by email, whatever the organisation's setting.
alter table notification add column private boolean not null default false;
alter table notification add column meta jsonb not null default '{}';
alter table notification add column acknowledged_at timestamptz;
alter table notification add column archived_at timestamptz;
alter table notification add column snoozed_until timestamptz;

create trigger audit_commitment after insert or update or delete on commitment for each row execute function audit_row();

-- Confidential reports leave a trace in the audit log without their contents or the people involved.
create function audit_flag_row() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare o jsonb; n jsonb; r jsonb; hidden text[] := array['title','description','impact','evidence','implicated','corrective_action','root_cause','resolution',
  'reporter_id','owner_id','escalate_to','closed_by','department','related_collection','related_id','category'];
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  r := coalesce(n, o);
  if coalesce((o->>'confidential')::boolean, false) or coalesce((n->>'confidential')::boolean, false) then o := o - hidden; n := n - hidden; end if;
  insert into audit_log(tenant_id, actor_id, action, entity, entity_id, before, after)
  values (r->>'tenant_id', case when (r->>'confidential')::boolean then null else nullif(current_setting('app.actor_id', true), '') end, lower(tg_op), 'flag', r->>'id', o, n);
  return null;
end $$;
create trigger audit_flag after insert or update or delete on flag for each row execute function audit_flag_row();

do $$ declare t text; begin
  foreach t in array array['counter','commitment','record_event','flag'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I to titan_app
      using (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))
      with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))', t);
  end loop;
end $$;
grant select, insert, update on counter, commitment, flag to titan_app;
grant select, insert on record_event to titan_app;

-- Existing organisations: issue access starts equal to work access, and administrators gain the new rights.
update role set permissions = jsonb_set(permissions, '{resources,issues}', coalesce(permissions->'resources'->'work', '{"read":"none","write":"none"}'::jsonb)) where not permissions->'resources' ? 'issues';
update role set permissions = jsonb_set(permissions, '{capabilities}', permissions->'capabilities' || '["issues.confidential","announcements.publish","updates.manage"]'::jsonb) where key = 'super_admin' and not permissions->'capabilities' ? 'issues.confidential';
