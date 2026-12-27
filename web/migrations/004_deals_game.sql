-- Who works a deal, who converted it, why it was lost, what happens next. Monthly points.
alter table deals add owner_id uuid references users on delete set null, add won_by uuid references users on delete set null, add won_at timestamptz, add lost_at timestamptz,
  add lost_reason text, add follow_up_on date, add follow_up_note text not null default '';
create table deal_helpers (deal_id uuid not null references deals on delete cascade, user_id uuid not null references users on delete cascade, primary key (deal_id, user_id));
create table deal_events (
  id bigint generated always as identity primary key, workspace_id uuid not null references workspaces on delete cascade, deal_id uuid not null references deals on delete cascade,
  kind text not null, detail text not null default '', by_user uuid references users on delete set null, at timestamptz not null default clock_timestamp()
);
create index on deal_events (deal_id, id);
create index on deals (workspace_id, won_at) where won_at is not null;
create index on deals (workspace_id, owner_id);
create index on deals (contact_id);
update deals d set owner_id = (select v.owner_id from conversations v where v.contact_id = d.contact_id and v.owner_id is not null order by v.last_message_at desc limit 1);
update deals d set won_at = moved_at, won_by = owner_id from stages s where s.id = d.stage_id and s.kind = 'won';
update deals d set lost_at = moved_at from stages s where s.id = d.stage_id and s.kind = 'lost';
insert into deal_events (workspace_id, deal_id, kind, at) select workspace_id, id, 'created', created_at from deals;

create table games (
  workspace_id uuid primary key references workspaces on delete cascade, enabled boolean not null default true,
  win int not null default 50, assist int not null default 15, rescue int not null default 8, cover int not null default 5, reply int not null default 1,
  team_goal int, prize text not null default '', closed_month date not null default (date_trunc('month', now()) - interval '1 month')::date
);
insert into games (workspace_id) select id from workspaces;
create table month_results (
  workspace_id uuid not null references workspaces on delete cascade, month date not null, user_id uuid references users on delete set null, name text not null,
  rank int not null, points int not null, wins int not null, helped int not null, rescues int not null, covers int not null, replies int not null, awards text[] not null default '{}',
  primary key (workspace_id, month, rank, name)
);
