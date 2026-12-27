#!/bin/sh
# Saves the database and uploaded files to ./backups. Keep a copy of .env too: APP_KEY is needed to read saved keys.
# Backups older than KEEP_DAYS (14) are removed, but the newest 7 always stay.
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p backups
at="$(date +%Y%m%d-%H%M%S)"
done=no
trap 'rm -f "backups/$at.dump.part" "backups/$at-files.tar.part"; [ $done = yes ] || { rm -f "backups/$at.dump"; echo "The backup FAILED. Nothing was saved." >&2; ./scripts/alarm.sh "The backup FAILED. Nothing was saved."; }' EXIT
# Old ones go first. Otherwise a disk filled by backups could never be freed by one.
# Only files this script named are ever removed.
ls backups | grep -E '^[0-9]{8}-[0-9]{6}\.dump$' | sort -r | tail -n +8 | while read -r f; do
  if [ -n "$(find "backups/$f" -mtime "+${KEEP_DAYS:-14}")" ]; then rm -f "backups/$f" "backups/${f%.dump}-files.tar"; echo "Removed old backup ${f%.dump}"; fi
done
# Stop before the disk is full, because that would stop the database too.
last="$(ls backups | grep -E '^[0-9]{8}-[0-9]{6}\.dump$' | sort -r | head -n 1)"
if [ -n "$last" ]; then
  need=$(( $(du -k "backups/$last" | cut -f1) + $(du -k "backups/${last%.dump}-files.tar" 2>/dev/null | cut -f1 || echo 0) + 0 ))
  free=$(df -Pk backups | awk 'NR==2 {print $4}')
  if [ "$free" -lt $((need * 2)) ]; then echo "Not enough disk space for a backup. Move old ones from ./backups to another machine." >&2; exit 1; fi
fi
# Each step is on its own line, so any failure stops the script.
docker compose exec -T postgres pg_dump -U crm -Fc crm > "backups/$at.dump.part"
# Read it back, so a cut-off file is noticed now and not on the day it's needed.
docker compose exec -T postgres pg_restore --list < "backups/$at.dump.part" > /dev/null
# Its own container, so a backup works even when the web app is down.
docker compose run --rm -T --no-deps web tar -C /data -cf - . > "backups/$at-files.tar.part"
tar -tf "backups/$at-files.tar.part" > /dev/null
mv "backups/$at.dump.part" "backups/$at.dump"
mv "backups/$at-files.tar.part" "backups/$at-files.tar"
done=yes
echo "Saved backups/$at.dump and backups/$at-files.tar"
# Shown on the Brands page. A missing table (an older version) doesn't matter.
docker compose exec -T postgres psql -qU crm -d crm -c "insert into app_state (name, value) values ('backup', '$at') on conflict (name) do update set value = excluded.value, at = now()" >/dev/null 2>&1 || true
# A second copy away from this server, so losing the server doesn't lose the backups too. The key to read saved passwords (.env) is never copied.
to="$(sed -n 's/^BACKUP_TO=//p' .env 2>/dev/null | tail -n 1 | tr -d "\"'")"
if [ -n "$to" ]; then
  case "$to" in
    *:*) copy() { scp -q -B -o ConnectTimeout=20 "backups/$at.dump" "backups/$at-files.tar" "$to/"; } ;;
    *) copy() { [ -d "$to" ] && cp "backups/$at.dump" "backups/$at-files.tar" "$to/"; } ;;
  esac
  if copy; then echo "Copied to $to"; else echo "The backup is saved here, but copying it to $to FAILED." >&2; ./scripts/alarm.sh "The backup was saved, but copying it away from the server FAILED."; fi
fi
