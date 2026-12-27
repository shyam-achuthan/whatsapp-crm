-- true when the system chose the owner. A person picked by an import, a call or a transfer is never swapped in the morning.
alter table conversations add column owner_auto boolean not null default false;
-- One file per quick reply, such as the price list.
alter table quick_replies add column file text, add column file_name text, add column file_mime text;
