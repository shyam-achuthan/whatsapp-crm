create extension if not exists pgcrypto;

create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null, slug text not null unique, domain text unique,
  brand_name text not null, brand_color text not null default '#d9480f', logo_file text,
  vertical text not null default 'general', currency text not null default 'INR', timezone text not null default 'Asia/Kolkata',
  active boolean not null default true,
  wa_mode text not null default 'simulator' check (wa_mode in ('simulator','cloud')),
  wa_phone_number_id text unique, wa_waba_id text, wa_display_phone text,
  wa_token_enc text, wa_app_secret_enc text, wa_verify_token text not null unique default encode(gen_random_bytes(16),'hex'),
  ai_enabled boolean not null default true, ai_instructions text not null default '', ai_key_enc text,
  auto_create_deal boolean not null default true,
  handoff_message text not null default 'Thanks! I am connecting you to a team member who will reply here shortly.',
  hours_start int not null default 9, hours_end int not null default 19, work_days int[] not null default '{1,2,3,4,5,6}',
  send_rate int not null default 10 check (send_rate between 1 and 80),
  created_at timestamptz not null default now()
);
create table users (
  id uuid primary key default gen_random_uuid(), email text not null unique, name text not null, password_hash text not null,
  is_agency_admin boolean not null default false, created_at timestamptz not null default now()
);
create table memberships (
  workspace_id uuid not null references workspaces on delete cascade, user_id uuid not null references users on delete cascade,
  role text not null check (role in ('owner','admin','agent')), primary key (workspace_id, user_id)
);
create table sessions (
  token_hash text primary key, user_id uuid not null references users on delete cascade,
  workspace_id uuid references workspaces on delete set null, expires_at timestamptz not null
);
create table invites (
  id uuid primary key default gen_random_uuid(), token_hash text not null unique,
  workspace_id uuid not null references workspaces on delete cascade, email text not null,
  role text not null check (role in ('owner','admin','agent')), expires_at timestamptz not null, accepted_at timestamptz
);
create table login_attempts (key text not null, at timestamptz not null default now());
create index on login_attempts (key, at);

create table contacts (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  name text not null default '', wa_id text, wa_user_id text, username text, email text, company text, notes text not null default '',
  tags text[] not null default '{}',
  opt_in text not null default 'unknown' check (opt_in in ('unknown','opted_in','opted_out')), opt_in_at timestamptz, opt_in_source text,
  source text not null default 'manual', created_at timestamptz not null default now(),
  unique (workspace_id, wa_id), unique (workspace_id, wa_user_id), check (wa_id is not null or wa_user_id is not null)
);
create index on contacts using gin (tags);

create table conversations (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  contact_id uuid not null unique references contacts on delete cascade,
  status text not null default 'open' check (status in ('open','closed')), assignee_id uuid references users on delete set null,
  ai_on boolean not null default true, needs_human boolean not null default false, handoff_reason text,
  unread int not null default 0, preview text not null default '', last_message_at timestamptz not null default now(), last_inbound_at timestamptz,
  created_at timestamptz not null default now()
);
create index on conversations (workspace_id, last_message_at desc);

create table broadcasts (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  name text not null, template_id uuid not null, variables jsonb not null default '[]', audience_tags text[] not null default '{}',
  status text not null default 'scheduled' check (status in ('scheduled','running','paused','completed','canceled')),
  scheduled_at timestamptz not null default now(), created_by uuid references users on delete set null,
  created_at timestamptz not null default now(), completed_at timestamptz
);

create table messages (
  id uuid primary key default gen_random_uuid(), seq bigint generated always as identity,
  workspace_id uuid not null references workspaces on delete cascade, conversation_id uuid not null references conversations on delete cascade,
  direction text not null check (direction in ('in','out','note')),
  sender text not null check (sender in ('customer','agent','ai','bot','broadcast','api')), author_id uuid references users on delete set null,
  kind text not null default 'text', body text not null default '', payload jsonb,
  media_file text, media_mime text, media_name text,
  wa_message_id text, status text not null default 'queued'
    check (status in ('queued','sending','sent','delivered','read','failed','received','canceled')), error text,
  billable boolean, pricing_category text, broadcast_id uuid references broadcasts on delete set null,
  created_at timestamptz not null default now(), unique (workspace_id, wa_message_id)
);
create index on messages (conversation_id, seq desc);
create index on messages (workspace_id, created_at);
create index on messages (broadcast_id) where broadcast_id is not null;

create table stages (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  name text not null, position int not null, kind text not null default 'open' check (kind in ('open','won','lost'))
);
create table deals (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  contact_id uuid not null references contacts on delete cascade, stage_id uuid not null references stages,
  title text not null, value numeric(14,2) not null default 0 check (value >= 0), created_at timestamptz not null default now(),
  moved_at timestamptz not null default now()
);
create index on deals (workspace_id, stage_id);

create table templates (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  name text not null, language text not null default 'en', category text not null default 'MARKETING',
  status text not null default 'PENDING', body text not null, variable_count int not null default 0,
  supported boolean not null default true, unique (workspace_id, name, language)
);
alter table broadcasts add foreign key (template_id) references templates;
create table broadcast_recipients (
  broadcast_id uuid not null references broadcasts on delete cascade, contact_id uuid not null references contacts on delete cascade,
  message_id uuid references messages on delete set null, skipped text, primary key (broadcast_id, contact_id)
);

create table faqs (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  question text not null, answer text not null, created_at timestamptz not null default now()
);
create table automations (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  name text not null, enabled boolean not null default true,
  trigger text not null check (trigger in ('first_message','keyword','outside_hours','no_reply')),
  keywords text[] not null default '{}', delay_hours int not null default 4, actions jsonb not null, created_at timestamptz not null default now()
);
create table automation_runs (
  automation_id uuid not null references automations on delete cascade, conversation_id uuid not null references conversations on delete cascade,
  anchor text not null, created_at timestamptz not null default now(), primary key (automation_id, conversation_id, anchor)
);
create table quick_replies (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  shortcut text not null, body text not null, unique (workspace_id, shortcut)
);
create table ai_runs (
  id bigint generated always as identity primary key, workspace_id uuid not null references workspaces on delete cascade,
  conversation_id uuid references conversations on delete set null, engine text not null, action text not null, reason text,
  input_tokens int not null default 0, output_tokens int not null default 0, created_at timestamptz not null default now()
);
create index on ai_runs (workspace_id, created_at);

create table api_keys (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  name text not null, key_hash text not null unique, hint text not null, last_used_at timestamptz, created_at timestamptz not null default now()
);
create table webhook_endpoints (
  id uuid primary key default gen_random_uuid(), workspace_id uuid not null references workspaces on delete cascade,
  url text not null, secret_enc text not null, last_status text, last_at timestamptz
);
create table jobs (
  id bigint generated always as identity primary key, kind text not null, payload jsonb not null,
  group_key text, priority int not null default 0, run_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','running','failed')), attempts int not null default 0,
  locked_at timestamptz, error text, created_at timestamptz not null default now()
);
create index on jobs (priority desc, run_at) where status = 'pending';
create index on jobs (group_key, id) where status in ('pending','running');
create table worker_heartbeat (id int primary key default 1, at timestamptz not null);
