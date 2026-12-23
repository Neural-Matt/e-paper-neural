-- Phase 4: meetings, strategy, documents and files.

create table meeting (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade, ref text not null, title text not null,
  kind text not null check (kind in ('executive','departmental','board','project','client','other')), starts_at timestamptz not null, minutes integer not null check (minutes between 5 and 1440), place text not null default '',
  series_id text not null, repeat text check (repeat in ('daily','weekly','monthly','quarterly')), organiser_id text not null, approver_id text,
  status text not null default 'scheduled' check (status in ('scheduled','held','cancelled')), agenda jsonb not null default '[]', notes text not null default '', transcript text not null default '',
  minutes_status text not null default 'draft' check (minutes_status in ('draft','submitted','approved')), minutes_approved_by text, minutes_approved_at timestamptz,
  version integer not null default 1, created_at timestamptz not null default now(),
  primary key (tenant_id, id), unique (tenant_id, ref), unique (tenant_id, series_id, starts_at),
  foreign key (tenant_id, organiser_id) references membership(tenant_id, id), foreign key (tenant_id, approver_id) references membership(tenant_id, id)
);
create table meeting_member (
  tenant_id text not null, meeting_id text not null, membership_id text not null, attendance text not null default 'invited' check (attendance in ('invited','accepted','declined','present','apologies','absent')), transcript_consent boolean not null default false,
  primary key (tenant_id, meeting_id, membership_id), foreign key (tenant_id, meeting_id) references meeting(tenant_id, id) on delete cascade, foreign key (tenant_id, membership_id) references membership(tenant_id, id)
);
create table meeting_outcome (
  id text not null default gen_random_uuid()::text, tenant_id text not null, meeting_id text not null, kind text not null check (kind in ('decision','action')), text text not null, record_id text, owner_id text,
  status text not null default 'agreed' check (status in ('agreed','implemented','verified','dropped')), outcome text not null default '', verified_by text, created_at timestamptz not null default now(),
  primary key (tenant_id, id), foreign key (tenant_id, meeting_id) references meeting(tenant_id, id) on delete cascade, foreign key (tenant_id, owner_id) references membership(tenant_id, id)
);

create table strategy_item (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade, parent_id text,
  kind text not null check (kind in ('vision','mission','objective','key_result','goal','plan','initiative','milestone','risk','benefit')), title text not null, description text not null default '',
  perspective text check (perspective in ('financial','customer','internal','learning')), owner_id text, department text, starts_on text, ends_on text,
  status text not null default 'planned' check (status in ('planned','on_track','at_risk','off_track','achieved','stopped')), facts jsonb not null default '{}', kpi_ids text[] not null default '{}', project_ids text[] not null default '{}', commitment_ids text[] not null default '{}', depends_on text[] not null default '{}',
  review_on text, archived_at timestamptz, version integer not null default 1, created_at timestamptz not null default now(),
  primary key (tenant_id, id), foreign key (tenant_id, parent_id) references strategy_item(tenant_id, id), foreign key (tenant_id, owner_id) references membership(tenant_id, id)
);

create table file (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade, name text not null, type text not null, size integer not null, sha256 text not null, content bytea not null,
  -- Access to a file always follows the item it is attached to.
  collection text not null, record_id text not null, uploaded_by text not null, created_at timestamptz not null default now(), deleted_at timestamptz,
  primary key (tenant_id, id), foreign key (tenant_id, uploaded_by) references membership(tenant_id, id)
);
create index file_record on file(tenant_id, collection, record_id) where deleted_at is null;

create table document (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade, title text not null, kind text not null, classification text not null check (classification in ('internal','restricted','confidential')),
  audience text not null check (audience in ('everyone','unit','people')), unit_id text, people text[] not null default '{}', owner_id text not null, approver_id text, must_acknowledge boolean not null default false,
  review_on text, expires_on text, retain_until text, related jsonb not null default '[]', live_version integer, archived_at timestamptz, created_at timestamptz not null default now(),
  primary key (tenant_id, id), foreign key (tenant_id, unit_id) references org_unit(tenant_id, id), foreign key (tenant_id, owner_id) references membership(tenant_id, id), foreign key (tenant_id, approver_id) references membership(tenant_id, id)
);
create table document_version (
  tenant_id text not null, document_id text not null, version integer not null, body text not null, note text not null default '', status text not null default 'draft' check (status in ('draft','submitted','approved','returned')),
  created_by text not null, created_at timestamptz not null default now(), decided_by text, decided_at timestamptz, decision_note text not null default '',
  primary key (tenant_id, document_id, version), foreign key (tenant_id, document_id) references document(tenant_id, id) on delete cascade
);
-- Approved text only, split at headings so that search results and answers can point to the exact section.
create table document_section (
  tenant_id text not null, document_id text not null, version integer not null, position integer not null, heading text not null, body text not null,
  words tsvector generated always as (setweight(to_tsvector('english', heading), 'A') || to_tsvector('english', body)) stored,
  primary key (tenant_id, document_id, position), foreign key (tenant_id, document_id) references document(tenant_id, id) on delete cascade
);
create index document_words on document_section using gin (words);
create table document_receipt (
  tenant_id text not null, document_id text not null, version integer not null, membership_id text not null, acknowledged_at timestamptz not null default now(),
  primary key (tenant_id, document_id, version, membership_id), foreign key (tenant_id, document_id) references document(tenant_id, id) on delete cascade, foreign key (tenant_id, membership_id) references membership(tenant_id, id)
);

do $$ declare t text; begin
  foreach t in array array['meeting','meeting_member','meeting_outcome','strategy_item','file','document','document_version','document_section','document_receipt'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I to titan_app
      using (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))
      with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))', t);
    execute format('grant select, insert, update on %I to titan_app', t);
  end loop;
  -- Meeting notes, document text and file contents are left out of the general audit log. Each keeps its own history.
  foreach t in array array['meeting_outcome','strategy_item'] loop
    execute format('create trigger audit_%s after insert or update or delete on %I for each row execute function audit_row()', t, t);
  end loop;
end $$;
grant delete on meeting_member, document_section to titan_app;
alter table kpi add column version integer not null default 1;
alter table scorecard add column version integer not null default 1;
