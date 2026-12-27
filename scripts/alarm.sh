#!/bin/sh
# Usage: ./scripts/alarm.sh "What happened". Posts to ALERT_URL from .env, if there is one. Never fails, so it can't stop what called it.
cd "$(dirname "$0")/.." || exit 0
url="$(sed -n 's/^ALERT_URL=//p' .env 2>/dev/null | tail -n 1 | tr -d "\"'")"
[ -n "$url" ] || exit 0
# Only plain characters, so the text can't break the JSON.
text="$(printf '%s' "WhatsApp CRM on $(hostname): $1" | tr -cd 'A-Za-z0-9 .,:;/()_-')"
curl -fsS -m 10 -o /dev/null -H 'content-type: application/json' -d "{\"text\":\"$text\"}" "$url" || echo "ALERT_URL didn't accept the message." >&2
exit 0
