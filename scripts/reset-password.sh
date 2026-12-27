#!/bin/sh
# Usage: ./scripts/reset-password.sh person@example.com
set -eu
cd "$(dirname "$0")/.."
email="${1:?Usage: reset-password.sh EMAIL}"
docker compose exec -T -e EMAIL="$email" worker node dist/reset-password.mjs
