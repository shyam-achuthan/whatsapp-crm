# Security

## Report a problem

Please don't open a public issue. On GitHub, open the **Security** tab and choose **Report a vulnerability**, so only the maintainer sees it. Say what you did, what happened, and which version or commit you used. Please don't test on an install that isn't yours, and never include real customers' data.

Fixes go to `main`. There are no separate older versions, so update with `./scripts/upgrade.sh`.

## If you run the app

- Put it behind HTTPS, and keep port 3200 and Postgres closed to the internet. `docker compose --profile https up -d` does this for you.
- With your own proxy, forward `Host`, `X-Forwarded-Proto` and `X-Forwarded-For` as described in [SETUP.md](SETUP.md#4-go-live-on-whatsapp). Sign-in limits depend on the last one.
- Set `SEED_DEMO=false`, and leave `COMPOSE_PROFILES` and `PRIVATE_TOOL_HOSTS` empty in production.
- Keep `.env` private. `APP_KEY` opens every saved token, so store a copy apart from the backups. Backups aren't encrypted.
- Turn on sign-in codes, and require them for admins under **Settings → Access**.
- `FCM_SERVICE_ACCOUNT` can send alerts to every phone. Treat it like `APP_KEY`.
- Mark a connected tool as safe for the AI only if it can't change anything and checks the phone number it is given.

## What the app does

- Brands are kept apart in every query, and tests try each button and address as another brand, as an agent and signed out.
- Passwords are hashed with scrypt, saved tokens are encrypted with AES-256-GCM, and session and API keys are stored only as hashes.
- WhatsApp and Shopify notices must carry a valid signature. Requests that are too large are cut off.
- Webhooks and tools can't reach private addresses unless whoever runs the install allows a host by name.
- The phone app keeps its sign-in in the phone's secure storage and saves no chats. Its addresses ignore browser cookies, so another website can't use them.
- Pages run only the app's own scripts, and customers' files can never run as a page.

The project has had an internal review, not an independent audit.
