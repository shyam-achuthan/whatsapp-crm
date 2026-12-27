#!/bin/sh
# Runs type checks, unit tests and end-to-end engine tests against a throwaway Postgres.
set -eu
cd "$(dirname "$0")/../web"
name="crm-test-$$"
docker run -d --rm --name "$name" -e POSTGRES_PASSWORD=test -e POSTGRES_DB=crm_test -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data postgres:17-alpine -c fsync=off >/dev/null
trap 'docker stop -t 1 "$name" >/dev/null' EXIT
port="$(docker port "$name" 5432 | sed 's/.*://')"
npx tsc --noEmit & types=$!
until docker exec "$name" pg_isready -h 127.0.0.1 -U postgres -d crm_test >/dev/null 2>&1; do sleep 0.3; done
export APP_KEY="$(printf 'ab%.0s' $(seq 32))"
url="postgres://postgres:test@127.0.0.1:$port/crm_test" out="$(mktemp -d)" n=8 bad=0 pids=""
export DATA_DIR="$out/files"
DATABASE_URL="$url" npx tsx --test tests/unit.test.ts >"$out/unit" 2>&1 & pids="$!"
docker exec "$name" createdb -U postgres crm_test_a
TSX_TSCONFIG_PATH=tests/tsconfig.json DATABASE_URL="${url}_a" npx tsx --test tests/actions.test.ts >"$out/actions" 2>&1 & pids="$pids $!"
docker exec "$name" createdb -U postgres crm_test_r
TSX_TSCONFIG_PATH=tests/tsconfig.json DATABASE_URL="${url}_r" npx tsx --test tests/routes.test.ts >"$out/routes" 2>&1 & pids="$pids $!"
docker exec "$name" createdb -U postgres crm_test_c
DATABASE_URL="${url}_c" npx tsx --test tests/chaos.test.ts >"$out/chaos" 2>&1 & pids="$pids $!"
for i in $(seq $n); do
  docker exec "$name" createdb -U postgres "crm_test_$i"
  SHARD="$i/$n" DATABASE_URL="${url}_$i" npx tsx --test tests/flow.test.ts >"$out/flow$i" 2>&1 & pids="$pids $!"
done
# A run that never ends is a failure too, and it should say so.
( sleep 240; echo "TIMED OUT after 4 minutes" >>"$out/unit"; kill $pids 2>/dev/null; sleep 2; kill -9 $pids 2>/dev/null ) >/dev/null 2>&1 & dog=$!
for p in $pids; do wait "$p" || bad=1; done
kill $dog 2>/dev/null || true
cat "$out"/unit "$out"/actions "$out"/routes "$out"/chaos "$out"/flow*; rm -r "$out"
if wait $types; then echo "Types OK"; else bad=1; fi
[ $bad = 0 ] && echo "ALL PASSED" || { echo "SOME CHECKS FAILED"; exit 1; }
