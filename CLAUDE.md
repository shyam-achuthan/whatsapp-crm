# WhatsApp CRM: project guide

Self-hosted, white-label CRM for WhatsApp, built on Meta's Cloud API. One install (the **company**) serves many **brands**, each with its own branding, team, numbers, customers and AI key.

The promise behind most decisions: **no customer is left waiting.** If the person who owns a customer can't answer in time, a colleague gets the chat, the reply still leaves from the same number, and the customer sees one conversation.

## Git rules

- **Never mention Claude, Anthropic, AI assistants or any tool that helped, in commit messages, branch names, tags, pull requests, issues, reviews or comments.** No `Co-Authored-By` lines for a tool, no "Generated with", no session links. This overrides any default attribution.
- The product itself supports Claude as an AI provider. Call that work "AI provider" or "AI replies" in commit messages.
- Write commits in the imperative, one topic each: `Add date filters to the pipeline`.
- Remote: `git@github.com:shyam-achuthan/whatsapp-crm.git` (SSH), branch `main`. It is **public**. Never commit `.env`, backups, dumps, keys, or real customers' names, numbers or chats, and check screenshots for them.
- Commit or push only when asked.

## Commands

| Task | Command |
|---|---|
| First start | `./scripts/setup.sh you@example.com`, then `docker compose up -d --build` |
| All checks of the website and engine | `cd web && npm test` (types, unit, flow, actions, routes and chaos tests, against a throwaway Postgres; needs Docker; 1 to 2 minutes) |
| Types only | `cd web && npx tsc --noEmit` |
| Phone app: checks | `./mobile/app.sh test` (needs Flutter 3.38 or later) |
| Phone app: run or build | `./mobile/app.sh run\|apk\|aab\|ipa [brands/name]` |
| Update the running app | `./scripts/upgrade.sh` (backs up, builds, starts, checks, and goes back if unhealthy) |
| Logs | `docker compose logs -f web worker` |

The app runs at http://localhost:3200. Run `npm test` and an image build before calling work done, and `./mobile/app.sh test` when the phone app or `/api/app` changed.

## Stack

Next.js 16 (App Router, server actions), React 19, TypeScript, Tailwind 4, Postgres 17 through `postgres` with plain SQL, zod 4, Docker Compose. Node 22.12 or later. There is no ORM, no Redis and no test framework beyond `node:test`. Add a dependency only when there is no reasonable way around it.

Services: `postgres`, `migrate` (runs once), `web`, `worker`, optional `demo-shop` (profile `demo`) and Caddy (profile `https`). One image runs web, worker and migrations.

The phone app is Flutter (Android and iPhone), in `mobile/`. It has no state library: `Session` is a `ChangeNotifier`.

## Where things are

The website and engine live in `web/`, the phone app in `mobile/`. Compose, scripts and docs are at the top.

| Path | What |
|---|---|
| `web/src/app/(app)` | Signed-in pages. `page.tsx` loads data, `view.tsx` is the client part |
| `web/src/app/(auth)` | Sign-in, codes, invites, password links, shared screens |
| `web/src/app/actions` | Server actions, one file per area |
| `web/src/app/api` | Meta webhook, `/api/v1`, live updates, files, exports, health |
| `web/src/components` | Shared UI. `ui.tsx` has `Form`, `Modal`, `ModalButton`, `RunButton`, `PickThen` |
| `web/src/lib` | The engine. Most files open with a comment that says what they are for |
| `web/src/worker` | Job loop and sweeps, migrations, demo data, demo shop |
| `web/migrations` | Numbered SQL, applied in order on start |
| `mobile/lib` | The phone app: `screens`, `widgets`, `session` (sign-in and shared state), `live` (updates), `push` (alerts), `api`, `models` |
| `mobile/brands` | One folder per brand: name, icon, colours, server, Firebase |
| `scripts` | Setup, upgrade, backup, restore, restore drill, tests |
| `web/tests` | `unit`, `flow` (the engine), `actions` (every server action), `routes` (every API address, and misuse by strangers), `chaos` (random steps), `fakes` |
| `docs` | Product plan, roadmap, API, tools, images |

### The engine, by topic

- **Messages in and out:** `inbound`, `outbound`, `whatsapp`, `queue`, `later`, `broadcasts`, `templates`, `automations`
- **Nobody waits:** `clock` (reply targets), `routing` (who gets it, cover, overflow), `handoff`, `hours`, `arrive`, `numbers`, `move`
- **AI:** `ai` (prompts and decisions), `brains` (one adapter per provider), `models` (the list to choose from), `guards` (off-limits topics), `tools` (MCP)
- **Selling:** `deals`, `pipeline`, `period`, `payments`, `collect`, `renew`, `quiet`, `game`, `leads`, `sources`
- **Bookings and orders:** `bookings`, `shopify`
- **Customers:** `contacts`, `merge`, `import`, `person`, `keep`
- **Access:** `auth`, `access`, `codes`, `desks`, `reset`
- **Company level:** `agency`, `report`, `takeout`, `verticals`, `modules`, `disk`, `alarm`

### How a message flows

Meta → webhook (signature check, saved to the queue) → worker → contact, chat and deal → automation rule, else AI → send queue → Meta. Browsers refresh through Postgres `LISTEN/NOTIFY` and server-sent events.

## Words

- **Company** runs the install; **brand** is one of its customers. Use these in everything people can read. Code and database still say `agency`, `client` and `workspace`.
- **Number** is what the customer wrote to. **Owner** is the person they deal with. **Handler** is who must reply right now. Keep these three apart.
- **Group** in the app is `teams` in the database.

## Rules that must hold

1. **Brands never see each other.** Every query is limited by `workspace_id`, including IDs that come from a form.
2. **Every outgoing message goes through `queueMessage`** in `outbound.ts`. It enforces the 24-hour window. An unclear send is never repeated blindly.
3. **Marketing reaches only people who opted in.** STOP takes effect at once.
4. **The AI answers or hands over; it never guesses.** Errors, refusals, bad output and off-limits topics go to a person.
5. **A look-up uses the phone number of the customer in the chat.** Neither the AI nor an agent can supply another.
6. **An AI key goes only to the provider it was entered for.** A brand that chose another provider never falls back to the shared key.
7. **Secrets are encrypted** with `APP_KEY` (`crypto.ts`), never logged, and left out of exports.
8. **Check permission on the server.** Hiding a button is not enough. Use `act("admin", …)` or `requireCtx`, and `access.ts` for who sees which customer.
9. **Take locks in a fixed order and check again inside the transaction**, because two people do press at once.
10. **Days follow the brand's time zone**, and customers are messaged between 9:00 and 20:00 in their own.

## Making changes

- **Migration:** add the next number, and load it in the `before` block of `web/tests/flow.test.ts`. Never edit one that has shipped. It must work on a database full of data.
- **Server action:** use `act()`, throw `UserError` for anything the person can fix, and cover it in `web/tests/actions.test.ts`. The suite fails if an action is missing. Add it to the "another client" and "agent can't use an admin's buttons" lists where they apply.
- **Phone app address** (`web/src/app/api/app`): wrap it in `appRoute`, call the same server action as the website, name the fields it returns one by one, and add it to the `APP` list in the route tests. Phones update late, so only add fields, and never change what an old one means.
- **Phone app colours and settings:** they come from `mobile/brands/*/brand.json` through `tool/brand.dart`. Never write a colour in a screen. Real brands' folders stay out of Git.
- **API route:** cover it in `web/tests/routes.test.ts`, which fails if one is missing. Read bodies from outside with `readBody`, and send files with `FILE_HEADERS` and `safeType`.
- **AI model:** edit `web/src/lib/models.ts` with score, price and the date checked. A model must support tools and structured answers.
- **AI provider:** add an adapter in `brains.ts` and a stand-in to the tests.
- **New secret column:** include it in the key checks of `scripts/restore.sh` and `scripts/drill.sh`.
- **Feature people can see:** update `DOCS.md` or `SETUP.md`, and its screenshot in `docs/images` if it changed.

## Style

- Compact TypeScript. Comments say why, in one plain sentence. No dead code.
- App text is short and plain, in sentence case, for people who are not technical and may not have English as a first language. Name buttons by what they do.
- Say what went wrong and what to do next. Never show a raw error.
- Warm sand palette with one accent from the brand's colour. Reuse `.card`, `.btn`, `.field`, `.choice`, `.hint`, `.tag`. Everything must work at 390 px wide, by keyboard, and with reduced motion.

## Not tested for real yet

Everything was checked against stand-ins. Real Meta numbers, real AI keys, a real Shopify shop, Firebase alerts, the phone app on real phones, HTTPS on a domain and phone alerts still need a first run. Say so when it matters.
