-- For businesses whose people go to the customer. One tap tells the customer who is coming, once per visit.
alter table workspaces add column goes_out boolean not null default false;
alter table bookings add column on_way_at timestamptz;
