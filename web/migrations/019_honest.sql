-- Everyone who let this wait go past its time. missed_by only says who shouldn't be picked again, and a handover clears it.
alter table conversations add column misses uuid[] not null default '{}';
update conversations set misses = missed_by;
-- The reply target had already passed when the customer was asked to wait, so the answer can't count as in time any more.
alter table conversations add column late boolean not null default false;
-- Whether the answer came by the time the customer was promised. Apart from met, which is about the reply target.
alter table waits add column kept boolean;
update waits set kept = met where promised;
-- A sale reopened to correct it and won again within a week keeps its first date, so it isn't counted in two months.
alter table deals add column was_won_at timestamptz, add column reopened_at timestamptz;
