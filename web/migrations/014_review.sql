-- What was said in a voice note, typed by a person. Included in search and in what the AI reads.
alter table messages add column transcript text;
-- A note from a lead to one person. Never shown to the customer, on the leaderboard or to other agents.
create table coaching_notes (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade, user_id uuid not null references users on delete cascade,
  author_id uuid references users on delete set null, conversation_id uuid references conversations on delete set null, body text not null, at timestamptz not null default now(), seen_at timestamptz
);
create index on coaching_notes (workspace_id, user_id, at desc);
