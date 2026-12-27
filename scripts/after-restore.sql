-- Run by restore.sh. The backup doesn't know what was sent after it was made, so nothing goes out by itself.
begin;
update broadcasts set status = 'paused', resume_at = null, problem = 'Restored from a backup. Part or all of it may already have gone out, so check before resuming' where status in ('scheduled', 'running');
update messages set status = 'canceled', error = 'Restored from a backup, so it may already have been sent' where status in ('queued', 'sending');
delete from jobs where kind not in ('wa_change', 'wa_status', 'media');
update jobs set status = 'pending', locked_at = null where status = 'running';
update later_messages set status = 'held', problem = 'Restored from a backup, so it may already have been sent' where status = 'waiting' and send_at < now() + interval '1 hour';
update bookings set asked_at = now(), call_from = now(), problem = 'Restored from a backup, so check with them by phone' where status = 'waiting' and asked_at is null and ask_at <= now() and (at is null or at > now());
update bookings set reminded_at = now() where status = 'confirmed' and reminded_at is null and remind_at <= now();
insert into automation_runs (automation_id, conversation_id, anchor)
  select a.id, v.id, m.id::text from automations a join conversations v on v.workspace_id = a.workspace_id and v.status = 'open'
  join lateral (select id from messages where conversation_id = v.id and direction <> 'note' order by seq desc limit 1) m on true where a.trigger = 'no_reply' on conflict do nothing;
-- Deleting old chats can't be undone, so a limit from the past must not start by itself. carry-over.sh brings back the one in use now.
update workspaces set keep_months = null, erased_to = null;
-- People who were signed out or removed since the backup must sign in again.
delete from sessions;
commit;
