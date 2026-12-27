-- One customer who writes from more than one number. The extra ones stay with the record, and each chat remembers which one it uses.
create table contact_ways (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade, contact_id uuid not null references contacts on delete cascade,
  wa_id text, wa_user_id text, wa_proven boolean not null default false, created_at timestamptz not null default now(),
  unique (workspace_id, wa_id), unique (workspace_id, wa_user_id), check (wa_id is not null or wa_user_id is not null)
);
create index on contact_ways (contact_id);
-- Empty means the customer's main number.
alter table conversations add column way_id uuid references contact_ways on delete set null;
create index on conversations (way_id) where way_id is not null;

-- A number that already belongs to somebody can't start a second record.
create function way_taken() returns trigger language plpgsql as $$ begin
  if exists (select 1 from contact_ways where workspace_id = new.workspace_id and (wa_id = new.wa_id or wa_user_id = new.wa_user_id)) then
    raise unique_violation using message = 'That number belongs to a joined customer';
  end if;
  return new; end $$;
create trigger contacts_way_taken before insert or update of wa_id, wa_user_id on contacts for each row execute function way_taken();

-- Templates that open with a picture, video or document. "supported" keeps meaning text only, so nothing automatic picks one it can't fill.
alter table templates add column header text check (header in ('IMAGE','VIDEO','DOCUMENT'));
alter table broadcasts add column file text, add column file_name text, add column file_mime text;
alter table later_messages add column file text, add column file_name text, add column file_mime text;
-- Meta keeps an uploaded file for 30 days, so one broadcast uploads its file once, not once per person.
create table wa_uploads (file text not null, phone_number_id text not null, media_id text not null, at timestamptz not null default now(), primary key (file, phone_number_id));
