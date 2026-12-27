-- Where customers come from.
create table referrals (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade, contact_id uuid not null references contacts on delete cascade,
  message_id uuid references messages on delete set null, label text not null, kind text not null default '', source_id text, headline text, url text, click_id text, at timestamptz not null default now()
);
create index on referrals (contact_id, at desc);
alter table contacts add lead_source text not null default '', add lead_auto boolean not null default false;
alter table deals add source text not null default '';
create table ad_spend (workspace_id uuid not null references workspaces on delete cascade, source text not null, month date not null, amount numeric(14,2) not null check (amount >= 0), primary key (workspace_id, source, month));

-- Visits and orders the customer has to confirm.
alter table templates add buttons text[] not null default '{}';
alter table workspaces add visit_template_id uuid references templates on delete set null, add order_template_id uuid references templates on delete set null, add shopify_secret_enc text;
create table bookings (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade, contact_id uuid not null references contacts on delete cascade,
  conversation_id uuid references conversations on delete set null, kind text not null check (kind in ('visit','order')), title text not null, detail text not null default '', ref text, value numeric(14,2),
  at timestamptz, user_id uuid references users on delete set null, status text not null default 'waiting' check (status in ('waiting','confirmed','change','cancelled','done','no_show')),
  ask_at timestamptz, asked_at timestamptz, remind_at timestamptz, reminded_at timestamptz, ask_message_id uuid references messages on delete set null, call_from timestamptz, calls int not null default 0, problem text,
  created_by uuid references users on delete set null, created_at timestamptz not null default now(), check (kind = 'order' or at is not null)
);
create unique index on bookings (workspace_id, kind, ref) where ref is not null;
create index on bookings (workspace_id, status, at);
create index on bookings (contact_id);
create index on bookings (ask_at) where asked_at is null and status = 'waiting';
create index on bookings (remind_at) where reminded_at is null and status = 'confirmed';
create index on bookings (ask_message_id);
