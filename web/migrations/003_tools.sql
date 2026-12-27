-- A business's own systems (products, orders, bookings), connected over MCP.
create table tool_servers (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  name text not null, url text not null, headers_enc text, enabled boolean not null default true,
  last_ok boolean, last_note text, last_at timestamptz, created_at timestamptz not null default now(), unique (workspace_id, name)
);
create table tools (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade, server_id uuid not null references tool_servers on delete cascade,
  name text not null, title text not null, description text not null default '', input_schema jsonb not null,
  access text not null default 'off' check (access in ('off','team','ai')), read_only boolean not null default false,
  -- Personal lookups: this input is always the customer's own WhatsApp number, filled in by us.
  phone_param text, phone_plus boolean not null default false, same_for_all boolean not null default false, changed boolean not null default false,
  unique (server_id, name), check (access <> 'ai' or (read_only and (phone_param is not null or same_for_all)))
);
create index on tools (workspace_id) where access <> 'off';
create table tool_calls (
  id bigint generated always as identity primary key, workspace_id uuid not null references workspaces on delete cascade, conversation_id uuid references conversations on delete set null,
  tool_id uuid references tools on delete set null, tool text not null, user_id uuid references users on delete set null, args jsonb not null, ok boolean not null, error text, ms int not null, at timestamptz not null default now()
);
create index on tool_calls (workspace_id, id desc);
