-- Which day's results a change belongs to, and by how much. Lets anyone see what moved in a month that was already reported.
alter table deal_events add column about date, add column delta numeric(14,2);
create index on deal_events (workspace_id, about) where about is not null;
-- What someone aims to win in a month, in the workspace's currency. Empty means no target.
alter table memberships add column target numeric(14,2) check (target > 0);
