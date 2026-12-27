#!/bin/sh
# Upgrades safely: backs up, builds, starts the new version and checks it. If it isn't healthy, the previous version is started again.
set -eu
cd "$(dirname "$0")/.."
# A worker that starts, says hello and crashes isn't healthy.
steady() {
  id="$(docker compose ps -q worker)"; before="$(docker inspect -f '{{.RestartCount}}' "$id" 2>/dev/null)"; sleep 6
  [ "$(docker inspect -f '{{.State.Running}} {{.RestartCount}}' "$id" 2>/dev/null)" = "true $before" ]
}
healthy() {
  i=0
  # Whatever the old worker said last doesn't count.
  docker compose exec -T postgres psql -qU crm -d crm -c "update worker_heartbeat set at = now() - interval '2 minutes'" >/dev/null 2>&1 || true
  while [ $i -lt 45 ]; do
    docker compose exec -T web wget -qO- "http://127.0.0.1:3000/api/health?web" 2>/dev/null | grep -q '"database":true,"worker":true' && steady && return 0
    i=$((i + 1)); sleep 2
  done
  return 1
}
./scripts/backup.sh
had=no; if docker image inspect whatsapp-crm:local >/dev/null 2>&1; then docker image tag whatsapp-crm:local whatsapp-crm:previous; had=yes; fi
echo "Building the new version. The current one keeps running."
docker compose build migrate
echo "Starting it."
if docker compose up -d && healthy; then echo "Upgrade finished and healthy."; exit 0; fi
echo "The new version isn't healthy. Its last messages:" >&2
./scripts/alarm.sh "An upgrade failed. Going back to the previous version."
docker compose logs --tail 20 migrate web worker >&2 || true
[ $had = yes ] || { echo "There is no previous version to go back to." >&2; exit 1; }
docker image tag whatsapp-crm:previous whatsapp-crm:local
docker compose up -d --no-build
if healthy; then echo "The previous version is running again. Your data was kept." >&2; else echo "The previous version didn't start either. The backup from just now is in ./backups; bring it back with ./scripts/restore.sh." >&2; fi
exit 1
