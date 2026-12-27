-- When a person last did something, kept as it happens. Working it out from the messages took a minute with 30,000 open deals.
alter table conversations add column touched_at timestamptz;
alter table deals add column worked_at timestamptz;
update conversations v set touched_at = m.at from (select conversation_id, max(created_at) as at from messages where direction = 'in' or sender = 'agent' group by 1) m where m.conversation_id = v.id;
update deals d set worked_at = e.at from (select deal_id, max(at) as at from deal_events where by_user is not null group by 1) e where e.deal_id = d.id;
create function touch_chat() returns trigger language plpgsql as $$ begin update conversations set touched_at = greatest(touched_at, new.created_at) where id = new.conversation_id; return null; end $$;
create trigger messages_touch after insert on messages for each row when (new.direction = 'in' or new.sender = 'agent') execute function touch_chat();
create function touch_deal() returns trigger language plpgsql as $$ begin update deals set worked_at = greatest(worked_at, new.at) where id = new.deal_id; return null; end $$;
create trigger deal_events_touch after insert on deal_events for each row when (new.by_user is not null) execute function touch_deal();

-- Searching what was said, without reading every chat.
create extension if not exists pg_trgm;
create index messages_words_idx on messages using gin (body gin_trgm_ops);
create index messages_heard_idx on messages using gin (transcript gin_trgm_ops) where transcript is not null;
