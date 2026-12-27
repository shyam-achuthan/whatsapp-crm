-- Who can see which customers, group leads, and a record of who looked at what.
alter table workspaces add visibility text not null default 'all' check (visibility in ('all','group','own')), add mask_numbers boolean not null default false;
alter table workspaces alter visibility set default 'group';
alter table team_members add lead boolean not null default false;
create index on team_members (user_id);
alter table contacts add created_by uuid references users on delete set null;
alter table games add open_ranks boolean not null default true;
create index on conversations (workspace_id, team_id);
create index on deal_helpers (user_id);

create table access_log (
  id bigint generated always as identity primary key, workspace_id uuid not null references workspaces on delete cascade,
  user_id uuid references users on delete set null, user_name text not null, kind text not null,
  contact_id uuid references contacts on delete set null, detail text not null default '', at timestamptz not null default now()
);
create index on access_log (workspace_id, id desc);
create index on access_log (workspace_id, contact_id, id desc) where contact_id is not null;
create index on access_log (workspace_id, user_id, id desc);
