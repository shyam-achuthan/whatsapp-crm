-- Messages to one customer that go out at a chosen time.
create table later_messages (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade, conversation_id uuid not null references conversations on delete cascade,
  author_id uuid references users on delete set null, body text not null default '', template_id uuid references templates on delete cascade, variables jsonb not null default '[]',
  send_at timestamptz not null, status text not null default 'waiting' check (status in ('waiting','sent','held','canceled')), problem text, message_id uuid references messages on delete set null, created_at timestamptz not null default now()
);
create index on later_messages (send_at) where status = 'waiting';
create index on later_messages (conversation_id) where status in ('waiting','held');
create index on later_messages (author_id) where status = 'held';
alter table broadcasts add filter jsonb not null default '{}';
create index on broadcast_recipients (contact_id);
create table segments (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  name text not null, filter jsonb not null, created_at timestamptz not null default now(), unique (workspace_id, name)
);
