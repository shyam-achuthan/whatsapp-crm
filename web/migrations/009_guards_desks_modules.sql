-- Topics the bot and AI must leave to a person.
create table guards (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  name text not null, phrases text[] not null default '{}', reply text not null default '',
  -- both: what customers ask and what we would send. draft: only what we would send.
  checks text not null default 'both' check (checks in ('both','draft')), created_at timestamptz not null default now(), unique (workspace_id, name)
);
-- A browser at a counter that several people use. A PIN only works on one of these.
create table desks (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade, name text not null,
  token_hash text not null unique, lock_mins int not null default 5 check (lock_mins between 1 and 60), created_by uuid references users on delete set null, created_at timestamptz not null default now()
);
create index on desks (workspace_id);
alter table memberships add pin_hash text, add pin_fails int not null default 0;
-- pin: signed in with a PIN, so agent rights in the desk's workspace only.
alter table sessions add desk_id uuid references desks on delete cascade, add pin boolean not null default false;
alter table workspaces add hidden text[] not null default '{}';
