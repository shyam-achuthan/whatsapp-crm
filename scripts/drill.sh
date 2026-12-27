#!/bin/sh
# Usage: ./scripts/drill.sh [DATE]. Proves that a backup (the newest by default) can be restored.
# It uses a separate, temporary database on this machine. The running app isn't touched and nothing is ever sent, because the worker isn't started.
set -eu
cd "$(dirname "$0")/.."
at="${1:-$(ls backups 2>/dev/null | grep -E '^[0-9]{8}-[0-9]{6}\.dump$' | sort | tail -n 1 | sed 's/\.dump$//')}"
[ -n "$at" ] && [ -f "backups/$at.dump" ] || { echo "There is no such backup in ./backups." >&2; exit 1; }
export COMPOSE_PROJECT_NAME="crm-drill-$$" COMPOSE_PROFILES= PORT=0 BIND=127.0.0.1 ALERT_URL= SEED_DEMO=false
done=no
trap 'docker compose down -v >/dev/null 2>&1 || true; [ $done = yes ] || echo "The drill FAILED. This backup may not restore." >&2' EXIT
trap 'exit 1' INT TERM
sql() { docker compose exec -T postgres psql -qAt -v ON_ERROR_STOP=1 -U crm -d crm; }
echo "Restoring $at into a temporary database."
docker image inspect whatsapp-crm:local >/dev/null 2>&1 || docker compose build migrate
docker compose up -d --wait postgres >/dev/null 2>&1
docker compose exec -T postgres pg_restore -U crm -d crm --exit-on-error --no-owner < "backups/$at.dump"
docker compose run --rm -T migrate >/dev/null 2>&1 </dev/null
sql < scripts/after-restore.sql
enc="$(echo "select v from (select value_enc as v from app_secrets union all select wa_token_enc from workspaces union all select ai_key_enc from workspaces) x where v is not null limit 1" | sql)"
if [ -n "$enc" ]; then printf %s "$enc" | ./scripts/opens.sh || { echo "The saved keys in it don't open with the APP_KEY in .env." >&2; exit 1; }; fi
if [ -f "backups/$at-files.tar" ]; then docker compose run --rm -T --no-deps web tar -C /data -xf - < "backups/$at-files.tar"; fi
docker compose up -d --wait --no-deps web >/dev/null 2>&1
echo "select '  Brands ' || (select count(*) from workspaces) || ', contacts ' || (select count(*) from contacts) || ', messages ' || (select count(*) from messages) || ', newest ' || coalesce((select to_char(max(created_at), 'DD Mon YYYY HH24:MI TZ') from messages), 'none')" | sql
done=yes
echo "The backup restores, and the app starts on it. The temporary copy is being removed."
