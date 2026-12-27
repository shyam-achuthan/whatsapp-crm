-- When someone enquired somewhere other than WhatsApp, such as a property portal or a website form.
alter table contacts add column lead_at timestamptz;
create index on messages (workspace_id, created_at) where direction = 'out' and status = 'failed';
