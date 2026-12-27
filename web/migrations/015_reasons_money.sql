-- What customers write about, chosen with one tap after closing a chat. Always optional.
alter table workspaces add column reasons text[] not null default '{Question,Order,Price,Booking,Complaint,Return,Other}';
create table chat_reasons (
  id bigint generated always as identity primary key, workspace_id uuid not null references workspaces on delete cascade, conversation_id uuid not null references conversations on delete cascade,
  contact_id uuid not null references contacts on delete cascade, team_id uuid references teams on delete set null, by_user uuid references users on delete set null, reason text not null, at timestamptz not null default now()
);
create index on chat_reasons (workspace_id, at);
create index on chat_reasons (contact_id, at);
-- Money received on a deal, typed in by the team. The app never takes payments. A refund is a negative amount.
create table payments (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade, deal_id uuid not null references deals on delete cascade,
  amount numeric(14,2) not null check (amount <> 0), received_on date not null, note text not null default '', by_user uuid references users on delete set null, at timestamptz not null default now()
);
create index on payments (deal_id);
alter table deals add column balance_due_on date;
-- The last day this person was told about today's follow-ups.
alter table memberships add column due_told date;
