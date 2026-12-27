#!/bin/sh
# Creates .env with random secrets. Never overwrites an existing one.
set -eu
cd "$(dirname "$0")/.."
if [ -f .env ]; then echo ".env already exists. Nothing changed."; exit 0; fi
email="${1:-admin@example.com}"
rand() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
pw="$(rand 9)"
umask 077
sed -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(rand 20)|" -e "s|^APP_KEY=.*|APP_KEY=$(rand 32)|" \
    -e "s|^ADMIN_EMAIL=.*|ADMIN_EMAIL=$email|" -e "s|^ADMIN_PASSWORD=.*|ADMIN_PASSWORD=$pw|" -e "s|^DEMO_PASSWORD=.*|DEMO_PASSWORD=$(rand 9)|" .env.example > .env
echo "Created .env"
echo "Sign in with:  $email  /  $pw"
echo "Next:          docker compose up -d --build"
