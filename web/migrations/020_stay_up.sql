-- Which worker holds a job, so one that crashes and starts again takes its own work back at once.
alter table jobs add column locked_by text;
-- Proof that Meta reaches us with the right app secret. bad_n counts refused webhooks since the last good one.
alter table workspaces add column hook_ok_at timestamptz, add column hook_bad_at timestamptz, add column hook_bad_n int not null default 0, add column templates_at timestamptz;
-- What Meta says about the number itself: CONNECTED, PENDING, BANNED and so on.
alter table numbers add column meta_status text;
