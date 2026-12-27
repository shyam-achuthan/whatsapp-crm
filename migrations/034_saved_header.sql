-- One file kept with a template that opens with one, for messages nobody is there to choose a file for. With it, the template works everywhere a text one does.
alter table templates add column file text, add column file_name text, add column file_mime text;
-- A scheduled message can hold a file too, so it goes when the message does.
create function drop_later_file() returns trigger language plpgsql as $$ begin
  insert into dead_files (name) values (old.file) on conflict do nothing; return old; end $$;
create trigger later_messages_drop_file after delete on later_messages for each row when (old.file is not null) execute function drop_later_file();
