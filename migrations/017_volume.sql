-- STOP belongs to the phone number, so changing the number on a contact keeps it for the old one and finds it for the new one.
create function move_stop() returns trigger language plpgsql as $$ begin
  if new.wa_id is distinct from old.wa_id then
    if old.opt_in = 'opted_out' and old.wa_id is not null then
      insert into stops (workspace_id, phone_hash) values (old.workspace_id, encode(sha256(convert_to(old.wa_id, 'UTF8')), 'hex')) on conflict do nothing;
    end if;
    if new.wa_id is not null and exists (select 1 from stops where workspace_id = new.workspace_id and phone_hash = encode(sha256(convert_to(new.wa_id, 'UTF8')), 'hex')) then
      new.opt_in := 'opted_out'; new.opt_in_at := now(); new.opt_in_source := 'Opted out before';
    end if;
  end if;
  return new; end $$;
create trigger contacts_move_stop before update of wa_id on contacts for each row execute function move_stop();

-- Files whose message is gone. The worker removes them from disk.
create table dead_files (name text primary key, at timestamptz not null default now());
create function drop_file() returns trigger language plpgsql as $$ begin
  insert into dead_files (name) values (old.media_file) on conflict do nothing; return old; end $$;
create trigger messages_drop_file after delete on messages for each row when (old.media_file is not null) execute function drop_file();

-- Lookups and AI notes describe the customer, so what they say goes with the chat. The counts stay.
create function forget_chat() returns trigger language plpgsql as $$ begin
  update tool_calls set args = '{}', error = null where conversation_id = old.id;
  update ai_runs set reason = null where conversation_id = old.id;
  return old; end $$;
create trigger conversations_forget before delete on conversations for each row execute function forget_chat();
create index on tool_calls (conversation_id);
create index on ai_runs (conversation_id);

-- Failures from before someone pressed Resume don't count against the new try.
alter table broadcasts add column resumed_at timestamptz;
