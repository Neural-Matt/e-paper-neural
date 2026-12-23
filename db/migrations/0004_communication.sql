-- Phase 2: conversations, announcements and regular updates.

create table conversation (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  kind text not null check (kind in ('direct','group','channel','record')), name text not null default '', topic text not null default '',
  open boolean not null default false, -- a channel anyone inside the organisation may join
  collection text, record_id text, direct_key text, created_by text not null, archived_at timestamptz,
  created_at timestamptz not null default now(), last_message_at timestamptz,
  primary key (tenant_id, id), unique (tenant_id, direct_key), unique (tenant_id, collection, record_id)
);
create unique index conversation_channel on conversation(tenant_id, lower(name)) where kind = 'channel' and archived_at is null;
create table conversation_member (
  tenant_id text not null, conversation_id text not null, membership_id text not null, is_owner boolean not null default false,
  last_read bigint not null default 0, hidden boolean not null default false, joined_at timestamptz not null default now(),
  primary key (tenant_id, conversation_id, membership_id),
  foreign key (tenant_id, conversation_id) references conversation(tenant_id, id) on delete cascade,
  foreign key (tenant_id, membership_id) references membership(tenant_id, id) on delete cascade
);
create index conversation_mine on conversation_member(tenant_id, membership_id);
create table message (
  id bigint generated always as identity, tenant_id text not null, conversation_id text not null, author_id text not null,
  body text not null, reply_to bigint, mentions text[] not null default '{}', pinned boolean not null default false,
  edited_at timestamptz, deleted_at timestamptz, created_at timestamptz not null default now(),
  primary key (tenant_id, id), foreign key (tenant_id, conversation_id) references conversation(tenant_id, id) on delete cascade,
  foreign key (tenant_id, reply_to) references message(tenant_id, id), foreign key (tenant_id, author_id) references membership(tenant_id, id)
);
create index message_list on message(tenant_id, conversation_id, id desc);
create table message_version (
  tenant_id text not null, message_id bigint not null, body text not null, replaced_at timestamptz not null default now(),
  foreign key (tenant_id, message_id) references message(tenant_id, id) on delete cascade
);
create table message_link (
  tenant_id text not null, message_id bigint not null, kind text not null, target_id text not null, ref text not null default '', created_by text not null, created_at timestamptz not null default now(),
  primary key (tenant_id, message_id, kind, target_id), foreign key (tenant_id, message_id) references message(tenant_id, id) on delete cascade
);
create table message_bookmark (
  tenant_id text not null, membership_id text not null, message_id bigint not null, primary key (tenant_id, membership_id, message_id),
  foreign key (tenant_id, message_id) references message(tenant_id, id) on delete cascade
);

create table announcement (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  kind text not null, title text not null, body text not null, unit_id text, must_acknowledge boolean not null default false,
  publish_at timestamptz not null default now(), expires_at timestamptz, author_id text not null, announced boolean not null default false,
  withdrawn_at timestamptz, created_at timestamptz not null default now(),
  primary key (tenant_id, id), foreign key (tenant_id, unit_id) references org_unit(tenant_id, id), foreign key (tenant_id, author_id) references membership(tenant_id, id)
);
create table announcement_receipt (
  tenant_id text not null, announcement_id text not null, membership_id text not null, read_at timestamptz, acknowledged_at timestamptz,
  primary key (tenant_id, announcement_id, membership_id), foreign key (tenant_id, announcement_id) references announcement(tenant_id, id) on delete cascade
);

create table update_template (
  id text not null default gen_random_uuid()::text, tenant_id text not null references tenant(id) on delete cascade,
  name text not null, cadence text not null check (cadence in ('daily','weekly','monthly','quarterly','annual')), due_day integer not null default 5, due_time text not null default '16:00',
  open_days integer not null default 2, audience text not null check (audience in ('everyone','heads','unit','people')), unit_id text, people text[] not null default '{}',
  questions jsonb not null, active boolean not null default true, created_by text, created_at timestamptz not null default now(),
  primary key (tenant_id, id), foreign key (tenant_id, unit_id) references org_unit(tenant_id, id)
);
create table update_entry (
  id text not null default gen_random_uuid()::text, tenant_id text not null, template_id text not null, period text not null, membership_id text not null,
  department text, due_at timestamptz not null, answers jsonb not null default '{}', status text check (status in ('on_track','at_risk','off_track')),
  submitted_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (tenant_id, id), unique (tenant_id, template_id, period, membership_id),
  foreign key (tenant_id, template_id) references update_template(tenant_id, id), foreign key (tenant_id, membership_id) references membership(tenant_id, id) on delete cascade
);
create index update_open on update_entry(tenant_id, membership_id) where submitted_at is null;

create trigger audit_announcement after insert or update or delete on announcement for each row execute function audit_row();
create trigger audit_update_template after insert or update or delete on update_template for each row execute function audit_row();

do $$ declare t text; begin
  foreach t in array array['conversation','conversation_member','message','message_version','message_link','message_bookmark','announcement','announcement_receipt','update_template','update_entry'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I to titan_app
      using (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))
      with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), ''''))', t);
  end loop;
end $$;
grant select, insert, update on conversation, message, announcement, announcement_receipt, update_template, update_entry to titan_app;
grant select, insert, update, delete on conversation_member to titan_app;
grant select, insert on message_version, message_link to titan_app;
grant select, insert, delete on message_bookmark to titan_app;
