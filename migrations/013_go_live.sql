-- When this business first connected real WhatsApp numbers. Setup steps only count things that happened after it.
alter table workspaces add column connected_at timestamptz;
update workspaces set connected_at = created_at where wa_mode = 'cloud';
-- Added to phone numbers typed or imported without one.
alter table workspaces add column dial_code text not null default '';
update workspaces set dial_code = '91' where timezone = 'Asia/Kolkata';
-- Why a broadcast stopped by itself, and when one waiting for the morning goes on.
alter table broadcasts add column problem text, add column resume_at timestamptz;

-- STOP outlives the contact. Only a fingerprint of the number is kept.
create table stops (workspace_id uuid not null, phone_hash text not null, at timestamptz not null default now(), primary key (workspace_id, phone_hash));
create function keep_stop() returns trigger language plpgsql as $$ begin
  if old.opt_in = 'opted_out' and old.wa_id is not null and exists (select 1 from workspaces where id = old.workspace_id) then
    insert into stops (workspace_id, phone_hash) values (old.workspace_id, encode(sha256(convert_to(old.wa_id, 'UTF8')), 'hex')) on conflict do nothing;
  end if;
  return old; end $$;
create function recall_stop() returns trigger language plpgsql as $$ begin
  if new.wa_id is not null then
    delete from stops where workspace_id = new.workspace_id and phone_hash = encode(sha256(convert_to(new.wa_id, 'UTF8')), 'hex');
    if found then new.opt_in := 'opted_out'; new.opt_in_at := now(); new.opt_in_source := 'Opted out before'; end if;
  end if;
  return new; end $$;
create trigger contacts_keep_stop after delete on contacts for each row execute function keep_stop();
create trigger contacts_recall_stop before insert on contacts for each row execute function recall_stop();
