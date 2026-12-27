-- A broadcast can wait while the team is behind, so its replies don't bury customers who are already late.
alter table broadcasts add column hold_late int check (hold_late between 0 and 1000), -- waits while more customers than this are late
  add column holding int, -- how many were late when it last stopped to wait; null when it isn't waiting
  add column held_at timestamptz; -- when admins were last told
