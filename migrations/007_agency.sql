-- Running many clients: AI limits, reviewed monthly reports, and what the install last did.
alter table workspaces add ai_cap bigint check (ai_cap > 0), add ai_cap_alerted text;
create table client_reports (
  workspace_id uuid not null references workspaces on delete cascade, month date not null, data jsonb not null, note text not null default '',
  published_at timestamptz not null default now(), published_by uuid references users on delete set null, primary key (workspace_id, month)
);
create table app_state (name text primary key, value text not null default '', at timestamptz not null default now());
