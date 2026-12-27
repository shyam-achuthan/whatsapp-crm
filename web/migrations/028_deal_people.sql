-- One deal, several people: the couple and a parent, a student and whoever pays.
create table deal_people (
  workspace_id uuid not null references workspaces on delete cascade,
  deal_id uuid not null references deals on delete cascade, contact_id uuid not null references contacts on delete cascade,
  role text not null default '', created_at timestamptz not null default now(), primary key (deal_id, contact_id));
create index on deal_people (contact_id);
alter table workspaces add pay_template_id uuid references templates on delete set null;
