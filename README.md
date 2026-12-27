# WhatsApp CRM

Self-hosted, white-label CRM for WhatsApp, built on Meta's official Cloud API. One install serves many brands, each with their own branding, team, number and data.

Next.js 16, Postgres 17 and Docker Compose. No Redis or other services.

**What it does**

- **Answers every customer in time.** Many numbers, groups and people. If someone misses the reply target, a colleague gets the chat, and the reply still leaves from the original number.
- **Sells.** Pipeline with who converted each deal, a monthly leaderboard, lead sources, broadcasts to saved audiences.
- **Keeps promises.** Bookings and order confirmation with one-tap answers, scheduled messages, a call list for anyone who doesn't answer.
- **Uses your own systems.** Connect shop, stock or order tools over MCP. REST API and webhooks for the rest.
- **Stays in your control.** AI replies with off-limits topics and spending limits, who-sees-what rules, an activity record, shared screens with a PIN.
- **Resells.** Separate branding, team and data per brand, health overview, monthly reports.

More: [product plan](docs/PRD.md) · [roadmap and what each phase added](docs/ROADMAP.md) · [API](docs/API.md) · [connecting your own tools](docs/TOOLS.md)

## Start

You need Docker.

```sh
./scripts/setup.sh you@example.com   # creates .env and prints your password
docker compose up -d --build
```

Open http://localhost:3200. A demo store is loaded. In **Inbox**, press **Simulate** to write as a customer; everything runs as it would for a real message, but nothing is sent.

Each person has their own sign-in and dashboard. The demo team is `priya@example.com`, `rahul@example.com` and `neha@example.com`; their password is `DEMO_PASSWORD` in `.env`. To see a chat move between people, sign in as Priya in one browser and Rahul in another, send a message to Priya's number, and wait for the target to pass.

## Turn on AI replies

Each brand chooses its AI in **AI replies → Choose your AI**: Claude, OpenAI, Google Gemini, Google Vertex AI or OpenRouter, with its own key and a model from the list. Saving first runs a small test of the key, look-ups and answer format. Models that make more mistakes say so and ask for a confirmation. Or set `ANTHROPIC_API_KEY` in `.env` as a shared Claude key and run `docker compose up -d`. Without a key, the app runs in basic mode: it sends a saved answer when a question closely matches, and otherwise hands over to a person.

The default model is `claude-opus-5-6`, which requires Anthropic's 30-day data retention. Change it with `AI_MODEL`. The list of models, with scores and prices, is in `src/lib/models.ts`; review it every few months, because providers retire models. If a request is declined by a safety check, Claude Opus, Sonnet and Fable pass it to another Claude model; anything else hands over to a person. The AI answers only from the brand's own questions, answers and instructions.

## Go live on WhatsApp

1. **Domain and HTTPS.** Point your domain at the server. In `.env` set `APP_URL=https://crm.company.com` and `DOMAINS=crm.company.com`, then run `docker compose --profile https up -d`. If you use Coolify, Nginx or similar, proxy to port 3200 instead and forward `Host` and `X-Forwarded-Proto`.
2. **Meta app.** At developers.facebook.com create a Business app and add WhatsApp. Create a system user token with `whatsapp_business_messaging` and `whatsapp_business_management`.
3. **Connect.** In **Settings → WhatsApp**, choose Cloud API and enter the business account ID, token and app secret. The app checks them with Meta before switching over. If a number says it isn't registered, press **Register**. **Is it working?** on the same page then shows what has really been seen: messages arriving, replies delivered, templates approved.
4. **Webhook.** Copy the callback URL and verify token from the same page into Meta → WhatsApp → Configuration, and subscribe to `messages`.
5. **Templates.** In **Settings → Templates**, press **Sync from Meta** once. After that the app checks by itself and tells you when Meta approves one.

Every brand uses the same callback URL. Messages are routed by phone number and must be signed with that brand's own app secret.

## Set up the team

| Where | What to do |
|---|---|
| **Settings → Team** | Invite people. Record leave, and who covers. Set up a shared screen, such as a reception computer |
| **Settings → Groups** | Reply targets, working hours, who joins, and the group that helps when everyone misses a chat |
| **Settings → WhatsApp** | Add numbers. Give each a group and, if you like, an owner |
| **Settings → Access** | Who sees which customers, hidden phone numbers, and the activity record |
| **Settings → Business** | Hours, currency, and the reasons shown after closing a chat |
| **Settings → Bookings** | Confirmation messages, and orders from Shopify |
| **Settings → Tools** | Your own systems. See [docs/TOOLS.md](docs/TOOLS.md) |
| **AI replies** | Questions and answers, and topics the AI must leave to a person |
| **Your name → Alerts** | Alerts on your phone. They need HTTPS. On an iPhone, add the site to the home screen first |

**Shared screens.** Open the invite link on the shared computer, then each agent signs in with their name and a 4-digit PIN they set in their account. The screen locks when nobody uses it. Admins always sign in with a password.

**Shopify.** In Shopify, go to Settings → Notifications → Webhooks and add `orders/create` and `orders/cancelled` with the address shown in Settings → Bookings, then paste the signing secret there. Cash-on-delivery orders are then confirmed on WhatsApp. The app never cancels an order in Shopify: a customer's cancellation goes on the to-do list until someone says they stopped it.

## Add a brand

**Brands → Add a brand.** Pick a starter kit (clinic, real estate, store) or copy the setup of another brand, open the workspace, then set the logo in **Settings** and replace the placeholder answers in **AI replies**. Invite the brand's team from **Settings → Team**. For a custom domain, a company admin sets it in **Settings → Branding** and adds it to `DOMAINS`.

A copied setup brings groups, hours, stages, topics and rules. Rules arrive switched off, so check their wording first.

**When a brand leaves**, open their page: **Export everything** gives spreadsheets and files, and **Delete brand** removes them for good. Backups keep a copy until they are replaced.

On a brand's page you can also limit their monthly AI use, hide parts of the product they don't need, and share a monthly report by private link. If you turn on phone alerts, you hear when any brand's number goes down or messages stop.

Give a colleague access to every brand under **Brands → Company admins**. They need an account first. You get a link to send them, and access starts once they have used it to choose a new password.

## During the day

- **Finish shift**, on the dashboard, hands your waiting chats to available colleagues and stops new ones.
- **After closing a chat**, tap what it was about. It's optional. Team results shows the counts, and customers who came back with the same thing.
- **Money received** is on each deal, with a reminder date for the rest. The app only records it. It doesn't take payments.
- **Check the AI** once a week under AI replies: what customers asked, what it sent, and a button to fix the answer.
- **Forgotten password**: Settings → Team → New password makes a link that works once, for an hour. If the person works for several brands, a company admin has to make it.
- **Reset anyone's password as company admin**: Brands → People → Reset password. Send the person the link and they choose a new password. If a phone was lost or a password leaked, tick **Stop the old password now**.
- **Follow-ups** due today are on your dashboard, with one phone alert each morning. If someone is away, their follow-ups go to their cover, or to the admins.
- **Many chats at once**: press **Choose** above the inbox list, then hand them over or close them. Customers aren't messaged.
- **A customer asks for their data**: open them under Contacts. You can download everything, or delete them and their files. Backups keep a copy until they are removed.
- **Importing a list** first shows what will happen: new, already here, opted out and unusable rows. Nothing is saved until you press Import. The same file can bring open deals, past sales, owners and proof of consent from another CRM. The dialog lists the columns.
- **Check a figure**: Download, on Team results and beside last week's figures, gives you the rows behind it. **Month end**, on Team results, gives a full month at a time, and lists what changed after it ended.
- **A number stopped working?** Settings → WhatsApp shows **Move waiting** beside it. Everyone waiting gets a template from a working number and keeps their person and their place.
- **Broadcasts can wait for your team.** When you create one, choose how many late customers is too many. It pauses above that and carries on by itself.
- **Need more time to answer?** Press More time. Choose how long, or an exact time, and the customer is told. The clock runs to that moment.
- **Customers in other countries** are only messaged between 9:00 and 20:00 on their own clock. It comes from their number. If they live elsewhere, set the time zone on the contact. For countries with several time zones, such as the US, it's a guess and the chat says "About".
- **Voice note**: press it below the message box, speak, then listen before you send. The microphone needs HTTPS.
- **Renewals**: when you mark a deal won, choose when the next one should open. You can also set it on the won deal later.
- **Several people, one deal**: open the deal and press **Add person**, for example the parent who pays. The deal then shows in their chat too.
- **Ask for payment**: on a deal with a payment date. You see the message before it goes. For customers who last wrote over 24 hours ago, first choose a payment template in Settings → Bookings.
- **Working hours**: Settings → Team → Manage → Working hours. People then become Available and Away by themselves. The dialog can set the same hours for several people.
- **Was it solved?** Settings → Groups → Edit. Turn on the question for a group. Customers answer Yes or No after a chat is closed, and "No" opens it again.
- **Deals as a table**: in the pipeline, press **Table**. Sort by any column, choose a stage, and open a deal with one click. Admins can press **Export** for a CSV file of every deal that matches, on all pages.
- **Deals by date**: this week, last month, this quarter or your own dates, on the board, in the table and in Needs a next step. Then choose which date counts: added, won or lost, or the follow-up. Weeks start on Monday and quarters in January.
- **Renewals coming up**: in the pipeline, choose **Won, with a next date** instead of Everyone's deals.
- **Payments in parts**: open the deal and press **Split into payments**. You're reminded of each one.
- **Someone else goes on the visit?** Bookings → Change. Both people are told.
- **Quick replies with a file**: Settings → Business. Add your price list once, then type its shortcut in any chat.
- **The same customer twice?** An admin opens one under Contacts and presses **Join with another record**. Both numbers are kept, and replies go to the one they last used.
- **Broadcast with a picture or PDF**: create the template in WhatsApp Manager, press **Sync from Meta** under Settings → Templates, then choose the file when you send.
- **Tell a customer you're coming**: switch on "Our people go to the customer" in Settings, Bookings. Visits then get an **On the way** button.
- **Answer before the window closes**: choose **Reply window closing** above the inbox list. After 24 hours WhatsApp only allows templates.
- **All brand reports at once** (companies): Brands → **Monthly reports**. Write a note for each, then share them together.
- **Keyboard shortcuts** for the inbox are listed under **Help**, where each person can also turn them off.
- **When someone leaves**: Settings → Team → Manage → Remove. It asks who takes over, and what happens to the API keys and webhooks they made.
- **A broadcast stopped itself?** Its page says why. Resume it, or send it again to only the people it failed for.

## What it costs to run

The software is free, but running it is not: hosting, Meta's charges for template messages, and AI usage. The **Brands** page shows this month's paid messages and AI tokens per brand. Set an AI limit per brand there: at the limit, customers get saved answers or a person.

## Operate

| Task | Command |
|---|---|
| Logs | `docker compose logs -f web worker` |
| Health | `curl localhost:3200/api/health` |
| Back up | `./scripts/backup.sh` (also keep a copy of `.env`) |
| Turn off lost sign-in codes | Send the person a password link from **Settings → Team**. It also turns their codes off |
| Reset a password when nobody can sign in | `./scripts/reset-password.sh person@example.com` |
| Upgrade | `./scripts/upgrade.sh` backs up, builds, starts and checks. If the new version isn't healthy, it goes back to the old one |
| Back up every night | `crontab -e`, then `30 2 * * * cd /path/to/whatsappCRM && ./scripts/backup.sh` |

Practise once a month: `./scripts/drill.sh` restores the newest backup into a temporary database, starts the app on it, says how many contacts and messages it holds, and removes it again. The running app isn't touched and nothing is sent.

Restore: `./scripts/restore.sh DATE`, for example `./scripts/restore.sh 20261226-023000`. It works on a new install too, once `./scripts/setup.sh` has run and the two backup files are in `backups/`. It asks you to type RESTORE, backs up what is there now, and keeps the replaced database until you delete it. Afterwards broadcasts are paused, messages that were about to go out are cancelled, and everyone signs in again, so customers don't get the same message twice. What must not go back in time is carried over from the replaced database: STOPs, staff who left, changed passwords, and removed API keys, webhooks and phones. It prints who to check. If the old database can't be read, it tells you to check these by hand.

Backups are checked after they are written, and the script says FAILED if anything is wrong. It removes its own backups older than 14 days but always keeps the newest 7. Change that with `KEEP_DAYS`.

Monitoring: `/api/health` answers 503 when the database or the worker has stopped. Point an uptime checker at it. Set `ALERT_URL` in `.env` to a Slack or Google Chat webhook and the app also reports a stopped database or worker, a full disk, and failed backups and upgrades there. Run `docker compose up -d` afterwards. The Brands page also shows disk space, and company admins get an alert when it runs low.

Copy backups to another machine. Set `BACKUP_TO` in `.env` and each one is copied there too: a folder on another disk, or `user@host:folder` over SSH with a key that needs no password. If copying fails, `ALERT_URL` hears about it. Copies there are never deleted, and `.env` is never sent along, so keep that somewhere else safe. Backups hold customers' chats and aren't encrypted, so use an encrypted disk. The Brands page warns when the last one is over two days old, and company admins and `ALERT_URL` hear about it once a day.

Disk use over a year: old images can go with `docker image prune`, and replaced databases with the `dropdb` line that a restore prints.

`APP_KEY` encrypts the saved Meta and AI keys. Restoring on another server needs the `.env` the backup was made with, and the script stops before changing anything if the key is a different one. If the old key is gone for good, it can go on without: then the keys, webhooks and tool headers must be entered again, phones switch alerts on again, and people with app codes use a spare code or a password link.

## Develop

Node 22.12 or later. `npm test` runs type checks, unit tests, end-to-end engine tests and a test that presses every button's server action, against a throwaway Postgres and a fake Meta server. A new server action fails the tests until `tests/actions.test.ts` covers it.

```
src/app          pages, server actions, API routes
src/lib          the engine: inbound, outbound, clock, routing, ai, tools, bookings, broadcasts, queue
src/worker       background worker, migrations, demo data, demo shop
migrations       SQL, applied in order on start
```

How a message flows: Meta → webhook (signature check, saved to queue) → worker → contact, chat and deal → automation rule, else AI → send queue → Meta. Browsers update through Postgres `LISTEN/NOTIFY` and server-sent events.

## Limits worth knowing

- WhatsApp allows free-form replies for 24 hours after the customer's last message. After that, only an approved template.
- If a number is blocked, a backup number can continue the chat, but the customer sees a different number and it must start with a template. If Meta blocks the whole business account, all its numbers stop.
- When a group signs its messages, the owner's first name is shown even if a colleague is covering. Turn this off in Settings → Groups if you prefer.
- Tool servers that need OAuth or run as a local command (stdio) aren't supported.
