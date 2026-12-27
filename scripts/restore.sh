#!/bin/sh
# Usage: ./scripts/restore.sh 20261226-023000
# Brings back a backup from ./backups. What is there now is backed up first, and its database is kept under another name.
# Nothing already due is sent again: broadcasts wait for you to resume them, and queued messages are cancelled.
set -eu
cd "$(dirname "$0")/.."
exec 3<&0 </dev/null # Docker would swallow the answers typed for the questions below
at="${1:-}"
[ -n "$at" ] && [ -f "backups/$at.dump" ] || { echo "Usage: restore.sh DATE. You have:"; ls backups 2>/dev/null | sed -n 's/\.dump$//p'; exit 1; }
sql() { docker compose exec -T postgres psql -qAt -v ON_ERROR_STOP=1 -U crm -d "$1"; }
docker image inspect whatsapp-crm:local >/dev/null 2>&1 || docker compose build migrate
docker compose up -d --wait postgres
docker compose exec -T postgres pg_restore --list < "backups/$at.dump" > /dev/null || { echo "backups/$at.dump can't be read. Nothing was changed." >&2; exit 1; }
echo "This replaces everything since $at with that backup."
printf 'Type RESTORE to go on: '; read -r yes <&3 || yes=; [ "$yes" = RESTORE ] || { echo "Nothing was changed."; exit 1; }
if [ "$(echo "select to_regclass('users') is not null" | sql crm)" = t ]; then KEEP_DAYS=99999 ./scripts/backup.sh; fi
echo "Reading the backup into a new database."
printf 'set client_min_messages = warning;\ndrop database if exists crm_restore with (force);\n' | sql postgres
echo "create database crm_restore" | sql postgres
docker compose exec -T postgres pg_restore -U crm -d crm_restore --exit-on-error --no-owner < "backups/$at.dump"
# An older backup gets today's tables first. If that fails, nothing has changed yet.
docker compose run --rm -T migrate sh -c 'DATABASE_URL="${DATABASE_URL%/crm}/crm_restore" exec node dist/migrate.mjs'
# The saved keys in the backup only open with the APP_KEY they were made with.
lost=no
enc="$(echo "select v from (select value_enc as v from app_secrets union all select wa_token_enc from workspaces union all select ai_key_enc from workspaces union all select totp_enc from users union all select secret_enc from webhook_endpoints) x where v is not null limit 1" | sql crm_restore)"
if [ -n "$enc" ] && ! printf %s "$enc" | ./scripts/opens.sh; then
  echo "APP_KEY in .env isn't the one this backup was made with, so its saved keys can't be read. Copy APP_KEY from the old .env and run this again."
  printf 'If the old .env is gone for good, type LOST KEY to go on without them: '; read -r yes <&3 || yes=
  [ "$yes" = "LOST KEY" ] || { echo "drop database crm_restore with (force)" | sql postgres; echo "Nothing was changed."; exit 1; }
  lost=yes
fi
# Only now does anything stop or change.
docker compose stop web worker
old="crm_before_$(date +%Y%m%d_%H%M%S)"
printf 'alter database crm rename to %s;\nalter database crm_restore rename to crm;\n' "$old" | sql postgres
limits="$(echo "select id from workspaces where keep_months is not null" | sql crm | sed "s/.*/'&'/" | paste -sd, -)"
sql crm < scripts/after-restore.sql
./scripts/carry-over.sh "$old" crm
if [ -n "$limits" ]; then echo "select '  ' || brand_name || ' deleted old chats when this backup was made, and now keeps them. If that is wrong, set it again in Settings, Access.' from workspaces where keep_months is null and id in ($limits)" | sql crm; fi
if [ $lost = yes ]; then
  # New alert keys are made by themselves. Each phone has to switch alerts on again.
  echo "delete from app_secrets; delete from push_devices;" | sql crm
  echo "Enter these again: WhatsApp and AI keys, webhooks, tool headers. People switch phone alerts on again, and use a spare code or a password link instead of their app codes."
fi
if [ -f "backups/$at-files.tar" ]; then docker compose run --rm -T --no-deps web tar -C /data -xf - < "backups/$at-files.tar"; fi
docker compose up -d
echo "Restored $at. Check Broadcasts before resuming any, and call the bookings on the call list."
echo "The replaced database is kept as $old. When you're sure: docker compose exec postgres dropdb -U crm $old"
