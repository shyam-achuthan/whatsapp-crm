#!/bin/sh
# Usage: carry-over.sh OLD NEW. Run by restore.sh. Takes what must never go back in time from the replaced database:
# who said STOP, who left the team, and passwords and keys that were changed or removed since the backup.
set -eu
cd "$(dirname "$0")/.."
sql() { docker compose exec -T postgres psql -qAt -v ON_ERROR_STOP=1 -U crm -d "$1"; }
if [ "$(echo "select to_regclass('stops') is not null and exists (select 1 from information_schema.columns where table_name = 'users' and column_name = 'spare_codes')" | sql "$1" 2>/dev/null)" != t ]; then
  echo "The replaced database can't be read, so check by hand: people who said STOP since the backup, people who left, and API keys you removed."; exit 0
fi
# A new server's own empty database has nothing to do with the backup. Taking people and passwords from it would lock everyone out.
ids="$(echo "select id from workspaces" | sql "$1")"
if [ -z "$ids" ] || [ "$(echo "select count(*) from workspaces where id::text in ($(echo "$ids" | sed "s/.*/'&'/" | paste -sd, -))" | sql "$2")" = 0 ]; then
  echo "The replaced database holds none of the brands in this backup, so nothing was carried over from it."; exit 0
fi
tmp="$(mktemp)"; trap 'rm -f "$tmp"' EXIT
sql "$1" > "$tmp" <<'Q'
copy (
  select 'stop', workspace_id::text, phone_hash, null, null, null from stops
  union all select 'out', id::text, null, null, null, null from contacts where opt_in = 'opted_out'
  union all select 'user', id::text, password_hash, totp_enc, totp_at::text, spare_codes::text from users
  union all select 'admin', id::text, null, null, null, null from users where is_agency_admin
  union all select 'member', workspace_id::text, user_id::text, role, null, null from memberships
  union all select 'key', id::text, null, null, null, null from api_keys
  union all select 'hook', id::text, null, null, null, null from webhook_endpoints
  union all select 'device', id::text, null, null, null, null from push_devices
  union all select 'person', id::text, null, null, null, null from contacts
  union all select 'keep', w.id::text, to_jsonb(w)->>'keep_months', null, null, null from workspaces w
) to stdout;
Q
{ echo "begin; create temp table was (kind text, a text, b text, c text, d text, e text) on commit drop; copy was from stdin;"; cat "$tmp"; echo '\.'; cat <<'Q'
insert into stops (workspace_id, phone_hash) select a::uuid, b from was where kind = 'stop' and exists (select 1 from workspaces where id = a::uuid) on conflict do nothing;
update contacts c set opt_in = 'opted_out' where opt_in <> 'opted_out' and (c.id::text in (select a from was where kind = 'out') or (c.wa_id is not null and exists (select 1 from stops s where s.workspace_id = c.workspace_id and s.phone_hash = encode(sha256(convert_to(c.wa_id, 'UTF8')), 'hex'))));
update users u set password_hash = w.b, totp_enc = w.c, totp_at = w.d::timestamptz, spare_codes = w.e::text[] from was w where w.kind = 'user' and w.a = u.id::text;
update users set is_agency_admin = false where is_agency_admin and id::text not in (select a from was where kind = 'admin');
-- The lower of the two roles, so a demotion since the backup holds.
update memberships m set role = w.c from was w where w.kind = 'member' and w.a = m.workspace_id::text and w.b = m.user_id::text and array_position(array['agent','admin','owner'], w.c) < array_position(array['agent','admin','owner'], m.role);
create temp table back on commit drop as select m.workspace_id, m.user_id, u.name from memberships m join users u on u.id = m.user_id where not exists (select 1 from was w where w.kind = 'member' and w.a = m.workspace_id::text and w.b = m.user_id::text);
-- Someone who belongs nowhere any more can't sign in with the old password. A password link lets them back in if this was a mistake.
update users set password_hash = replace(gen_random_uuid()::text, '-', '') || ':' || encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'hex') where id in (select user_id from back) and id::text not in (select b from was where kind = 'member');
-- Nobody who left gets customers or alerts meanwhile.
update memberships m set role = 'agent', available = false, hours = null from back b where b.workspace_id = m.workspace_id and b.user_id = m.user_id;
delete from api_keys where id::text not in (select a from was where kind = 'key');
delete from webhook_endpoints where id::text not in (select a from was where kind = 'hook');
delete from push_devices where id::text not in (select a from was where kind = 'device') or user_id in (select user_id from back);
delete from invites where accepted_at is null;
delete from resets;
update workspaces x set keep_months = w.b::int from was w where w.kind = 'keep' and w.a = x.id::text;
select '  ' || name || ' had left the team, or joined another way. They are an agent without a working password. Remove them in Settings, Team, or send them a password link.' from back order by 1;
select '  ' || count(*) || ' contacts deleted since the backup are back. If any of them asked to be forgotten, delete them again.' from contacts where id::text not in (select a from was where kind = 'person') having count(*) > 0;
commit;
Q
} | sql "$2"
echo "Kept from the replaced database: STOPs, passwords, sign-in codes, how long chats are kept, and removed API keys and webhooks. Open invites were cancelled."
