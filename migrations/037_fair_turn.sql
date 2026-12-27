-- met and work_secs say how long the customer waited. These say how the person who answered did in the time they had the chat.
-- Empty when that can't be said fairly, such as a colleague stepping in after someone else let it go late.
alter table waits add column own_met boolean, add column own_secs integer, add column promised_by uuid references users on delete set null;
update waits set own_met = met, own_secs = work_secs where answered_by is not null and (cardinality(missed_by) = 0 or answered_by = any(missed_by));
update waits set promised_by = answered_by where promised;
-- A reminder that goes out even if the customer wrote in between, for example to say thanks.
alter table later_messages add column even_so boolean not null default false;
