#!/bin/sh
# Used by restore.sh and drill.sh. Reads one saved key and succeeds if APP_KEY opens it.
cd "$(dirname "$0")/.."
exec docker compose run --rm -T --no-deps web node -e 'const c=require("crypto"),b=Buffer.from(require("fs").readFileSync(0,"utf8").trim(),"base64"),d=c.createDecipheriv("aes-256-gcm",Buffer.from(process.env.APP_KEY,"hex"),b.subarray(0,12));d.setAuthTag(b.subarray(12,28));d.update(b.subarray(28));d.final()' 2>/dev/null
