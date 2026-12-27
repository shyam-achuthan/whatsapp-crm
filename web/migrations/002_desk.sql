-- Groups, several numbers per workspace, owner and handler, reply targets, leave.
create table teams (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  name text not null, is_default boolean not null default false,
  first_reply_mins int not null default 10 check (first_reply_mins between 1 and 1440), next_reply_mins int not null default 15 check (next_reply_mins between 1 and 1440),
  cover_mins int not null default 5 check (cover_mins between 1 and 1440), clock text not null default 'hours' check (clock in ('hours','always')),
  prefer_online boolean not null default true, sign_replies boolean not null default false, holding_message text not null default '',
  overflow_team_id uuid references teams on delete set null, created_at timestamptz not null default now(), unique (workspace_id, name)
);
create unique index on teams (workspace_id) where is_default;

alter table memberships add available boolean not null default true, add last_seen_at timestamptz, add last_assigned_at timestamptz;
create table team_members (
  team_id uuid not null references teams on delete cascade, workspace_id uuid not null, user_id uuid not null, primary key (team_id, user_id),
  foreign key (workspace_id, user_id) references memberships (workspace_id, user_id) on delete cascade
);
create table absences (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null, user_id uuid not null, starts_at timestamptz not null, ends_at timestamptz not null, cover_id uuid,
  check (ends_at > starts_at), foreign key (workspace_id, user_id) references memberships (workspace_id, user_id) on delete cascade,
  foreign key (workspace_id, cover_id) references memberships (workspace_id, user_id) on delete set null (cover_id)
);
create index on absences (workspace_id, user_id);
alter table invites add team_id uuid references teams on delete set null;

create table numbers (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  label text not null, phone_number_id text unique, display_phone text, team_id uuid not null references teams, owner_id uuid,
  is_default boolean not null default false, active boolean not null default true,
  health text not null default 'ok' check (health in ('ok','down')), health_note text, quality text, created_at timestamptz not null default now(),
  foreign key (workspace_id, owner_id) references memberships (workspace_id, user_id) on delete set null (owner_id)
);
create unique index on numbers (workspace_id) where is_default;

insert into teams (workspace_id, name, is_default) select id, 'Everyone', true from workspaces;
insert into team_members (team_id, workspace_id, user_id) select t.id, m.workspace_id, m.user_id from memberships m join teams t on t.workspace_id = m.workspace_id;
insert into numbers (workspace_id, label, phone_number_id, display_phone, team_id, is_default)
  select w.id, 'Main', w.wa_phone_number_id, w.wa_display_phone, t.id, true from workspaces w join teams t on t.workspace_id = w.id;
alter table workspaces drop column wa_phone_number_id, drop column wa_display_phone;

alter table conversations add number_id uuid references numbers, add team_id uuid references teams, add owner_id uuid references users on delete set null,
  add waiting_since timestamptz, add target_at timestamptz, add due_at timestamptz, add warn_at timestamptz, add escalated_at timestamptz, add missed_by uuid[] not null default '{}';
update conversations v set number_id = n.id, team_id = n.team_id, owner_id = v.assignee_id from numbers n where n.workspace_id = v.workspace_id;
alter table conversations alter number_id set not null, alter team_id set not null, drop constraint conversations_contact_id_key, add unique (contact_id, number_id);
create index on conversations (due_at) where waiting_since is not null;
create index on conversations (workspace_id, assignee_id) where waiting_since is not null;

alter table messages add on_behalf_of uuid references users on delete set null, add signed_as text;
alter table broadcasts add number_id uuid references numbers;

-- What happened to a chat, shown to the team inside the conversation.
create table conversation_events (
  id bigint generated always as identity primary key, workspace_id uuid not null references workspaces on delete cascade,
  conversation_id uuid not null references conversations on delete cascade, kind text not null,
  from_user uuid references users on delete set null, to_user uuid references users on delete set null, by_user uuid references users on delete set null,
  note text not null default '', at timestamptz not null default clock_timestamp()
);
create index on conversation_events (conversation_id, id);

-- One row per time a customer waited and was answered.
create table waits (
  id bigint generated always as identity primary key, workspace_id uuid not null references workspaces on delete cascade,
  conversation_id uuid not null references conversations on delete cascade, team_id uuid references teams on delete set null,
  owner_id uuid references users on delete set null, answered_by uuid references users on delete set null, sender text not null,
  waiting_since timestamptz not null, answered_at timestamptz not null default now(), work_secs int not null, met boolean not null, missed_by uuid[] not null default '{}'
);
create index on waits (workspace_id, answered_at);
