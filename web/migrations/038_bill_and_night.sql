-- A rule that couldn't send anything didn't really run.
alter table automation_runs add column did boolean not null default true;
-- Admins hear once when a tool server stops, and once when it's back. read_at is when its list of tools was last read.
alter table tool_servers add column fails int not null default 0, add column alerted boolean not null default false, add column read_at timestamptz;
create index messages_billable_idx on messages (workspace_id, created_at) where billable;
