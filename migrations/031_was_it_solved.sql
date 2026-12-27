-- Off for every group until an admin turns it on. The answers count for the group, never for a person.
alter table teams add column ask_solved boolean not null default false;
create table solved (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  conversation_id uuid not null references conversations on delete cascade, team_id uuid references teams on delete set null,
  message_id uuid references messages on delete set null, asked_at timestamptz not null default now(), yes boolean, answered_at timestamptz
);
create index on solved (conversation_id, asked_at desc);
create index on solved (workspace_id, asked_at);
