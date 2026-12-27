-- Alerts on phones, and replies that promise an answer later instead of giving one.
create table push_devices (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references users on delete cascade,
  endpoint text not null unique, p256dh text not null, auth text not null, label text not null default '', created_at timestamptz not null default now(), last_ok_at timestamptz
);
create index on push_devices (user_id);
create table app_secrets (name text primary key, value_enc text not null);
alter table workspaces add push_details boolean not null default false;
alter table conversations add promises int not null default 0, add promised boolean not null default false;
alter table waits add holding boolean not null default false, add promised boolean not null default false;
