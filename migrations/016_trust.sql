-- One-time links to choose a new password. An agency link also gives access to every client once the person has used it.
create table resets (
  token_hash text primary key, user_id uuid not null references users on delete cascade, workspace_id uuid references workspaces on delete cascade,
  agency boolean not null default false, made_by uuid references users on delete cascade, expires_at timestamptz not null default now() + interval '1 hour'
);
create index on resets (user_id);
-- What the AI was asked and what it sent, so a person can check it. Points at the messages, so deleting a contact removes the words too.
alter table ai_runs add column asked_id uuid references messages on delete set null, add column message_id uuid references messages on delete set null,
  add column verdict text check (verdict in ('fine','fixed')), add column checked_by uuid references users on delete set null, add column checked_at timestamptz;
create index on ai_runs (workspace_id, id desc) where verdict is null and action in ('reply','handoff');
