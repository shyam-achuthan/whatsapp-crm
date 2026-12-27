-- "Send again" reaches only the people it failed for, never whoever joined the audience since.
alter table broadcasts add column only_to uuid[];
-- An API call or a reply sent twice because the first answer got lost. response is null while the first one is still being handled.
create table once (key text primary key, response jsonb, at timestamptz not null default now());
-- The other system's own number for a deal or payment, so repeating a call changes nothing.
alter table deals add column ref text;
create unique index on deals (workspace_id, ref) where ref is not null;
alter table payments add column ref text;
create unique index on payments (workspace_id, ref) where ref is not null;
