# Set up and use WhatsApp CRM

[README](README.md) · [What every feature does](DOCS.md)

1. [Install](#1-install)
2. [Look around with the demo](#2-look-around-with-the-demo)
3. [Turn on AI replies](#3-turn-on-ai-replies)
4. [Go live on WhatsApp](#4-go-live-on-whatsapp)
5. [Set up the team](#5-set-up-the-team)
6. [Work with it every day](#6-work-with-it-every-day)
7. [Add a brand](#7-add-a-brand)
8. [Keep it running](#8-keep-it-running)
9. [If something goes wrong](#9-if-something-goes-wrong)

## 1. Install

You need a computer or server with Docker.

```sh
git clone https://github.com/shyam-achuthan/whatsapp-crm.git
cd whatsapp-crm
./scripts/setup.sh you@example.com   # creates .env and prints your password
docker compose up -d --build
```

Open http://localhost:3200 and sign in with that email and password.

**Keep a copy of `.env` somewhere safe.** Its `APP_KEY` unlocks your saved Meta and AI keys. Never share it or add it to Git.

## 2. Look around with the demo

A demo store is loaded in practice mode, so nothing is sent to anyone. In **Inbox**, press **Simulate** to write as a customer.

![Writing as a customer in practice mode](docs/images/simulate.webp)

**See a chat move between people:**

1. Sign in as `priya@example.com` in one browser and `rahul@example.com` in another. Their password is `DEMO_PASSWORD` in `.env`.
2. As the admin, press **Simulate** and write to **Priya, Sales**.
3. Don't answer. After 2 minutes the chat moves to Rahul, whose reply still leaves from Priya's number.

The dashboard lists what is left to do before you go live. Connecting WhatsApp removes the demo customers and people.

![The list of steps before going live](docs/images/practice.webp)

## 3. Turn on AI replies

1. Open **AI replies** and press **Change** beside who answers.
2. Choose a provider: Claude, OpenAI, Google Gemini, Google Vertex AI or OpenRouter.
3. Choose a model. A higher score usually means fewer mistakes. A less accurate model shows a warning that you have to accept.
4. Paste your key and press **Test and save**. The app tries the key, look-ups and answer format first. If the test fails, nothing changes.
5. Go back and fill in **Questions and answers**. The AI only answers from these, your instructions and the tools you connect.
6. Ask something under **Try it**. Nothing is sent to customers.

![Choosing a provider and a model](docs/images/choose-ai.webp)

Without a key, the app sends a saved answer when a question closely matches one, and otherwise passes the chat to a person.

To share one Claude key between brands that haven't chosen their own AI, set `ANTHROPIC_API_KEY` in `.env` and run `docker compose up -d`. `AI_MODEL` sets the model for that key. The default, `claude-opus-5-6`, requires Anthropic to keep requests for 30 days.

## 4. Go live on WhatsApp

1. **Domain and HTTPS.** Point your domain at the server. In `.env` set `APP_URL=https://crm.company.com` and `DOMAINS=crm.company.com`, then run `docker compose --profile https up -d`. If you use Coolify, Nginx or similar, send traffic to port 3200 instead, and forward `Host`, `X-Forwarded-Proto` and the visitor's address. In Nginx that last one is `proxy_set_header X-Forwarded-For $remote_addr;`. Without it everyone shares one limit on wrong passwords. Keep port 3200 itself closed to the internet.
2. **Meta app.** At developers.facebook.com, create a Business app and add WhatsApp. Create a system user token with `whatsapp_business_messaging` and `whatsapp_business_management`.
3. **Connect.** In **Settings → WhatsApp**, choose WhatsApp Cloud API, then enter the business account ID, token and app secret. The app checks them with Meta before switching over. If a number isn't registered, press **Register**.
4. **Webhook.** Copy the callback URL and verify token from the same page into Meta → WhatsApp → Configuration, and subscribe to `messages`.
5. **Templates.** In **Settings → Templates**, press **Sync from Meta** once. After that the app checks by itself and tells you when one is approved.
6. **Check.** Write to your number from your own phone and answer from the inbox. **Is it working?** shows what has really been seen.

![Connected numbers and the "Is it working?" checks](docs/images/whatsapp.webp)

Every brand uses the same callback URL. Messages are routed by phone number and must be signed with that brand's own app secret.

## 5. Set up the team

| Where | What to do |
|---|---|
| **Settings → Team** | Invite people. Record leave and who covers. Set working hours. Set up a shared screen, such as a reception computer |
| **Settings → Groups** | Reply targets, who joins, who leads, and which group helps when everyone misses a chat |
| **Settings → WhatsApp** | Give each number a group and, if you like, an owner |
| **Settings → Access** | Who sees which customers, hidden phone numbers, how long chats are kept, and the activity record |
| **Settings → Business** | Opening hours, time zone, currency, quick replies, pipeline stages and what customers write about |
| **Settings → Bookings** | Confirmation messages, payment reminders, and orders from Shopify |
| **Settings → Tools** | Your own systems. See [docs/TOOLS.md](docs/TOOLS.md) |
| **AI replies** | Questions and answers, and topics the AI must leave to a person |

![Reply targets and members of a group](docs/images/group-edit.webp)

**Start with short, honest targets.** For a small team, 10 minutes for new customers and 15 for later replies works well. Set a second group for when everyone misses a chat.

**Phone alerts.** Each person turns them on under their name, **Alerts**. They need HTTPS. On an iPhone, add the site to the home screen first.

**Shared screens.** Open the invite link on the shared computer. Each agent signs in with their name and a 4-digit PIN they set in their account. The screen locks when nobody uses it. Admins always sign in with a password.

**Shopify.** In Shopify, open Settings → Notifications → Webhooks. Add `orders/create` and `orders/cancelled` with the address shown in **Settings → Bookings**, then paste the signing secret there. The app never cancels an order in Shopify: a customer's cancellation stays on the to-do list until someone says they stopped it.

**Moving from another CRM.** Press **Import** under Contacts. The same file can bring open deals, past sales, owners and proof of consent, and the dialog lists the columns. You see what will happen before anything is saved.

## 6. Work with it every day

### If you answer customers

1. Open your **Dashboard**. It shows who is waiting for you, today's visits and follow-ups.
2. Press **Next chat** to take the most urgent one.
3. Can't answer yet? Press **More time** and the customer is told when to expect you.
4. Someone else should take it? Press **Hand over**, choose **Cover for now** or **Transfer the customer**, and leave a note.
5. After closing a chat, tap what it was about. It's optional.
6. Going home? Press **Finish shift**. Your waiting chats go to available colleagues.

![An agent's dashboard](docs/images/dashboard-agent.webp)

On a phone, use the [agent app](DOCS.md#phone-app). Enter the address of your CRM and sign in as usual.

### If you run the team

- **Every morning:** look at **Needs you now** on the dashboard, and **Needs a next step** in the pipeline.
- **Every week:** open **Team results**, then check a few AI answers under **AI replies → Check its answers**. Press **Fix** to correct one.
- **Every month:** set the team goal and prize on the **Leaderboard**, and download **Month end** from Team results.

### Common tasks

| You want to | Do this |
|---|---|
| Reset someone's password | **Settings → Team → Manage → New password** makes a link that works once, for an hour. If they work for several brands, a company admin uses **Brands → People → Reset password** |
| Lock out a lost phone | On the same screen under Brands → People, tick **Stop the old password now** |
| Remove someone who left | **Settings → Team → Manage → Remove**. It asks who takes over, and what happens to the API keys and webhooks they made |
| Move many chats at once | Press **Select** above the inbox list, then hand them over or close them. Customers aren't messaged |
| Give a customer their data, or delete it | Open them under **Contacts**. Backups keep a copy until they are removed |
| Join two records of one customer | Open one under **Contacts** and press **Join with another record** |
| Continue when a number stops working | **Settings → WhatsApp → Move waiting**. Everyone waiting gets a template from a working number |
| Send a broadcast again to people it failed for | Open the broadcast and press **Send again** |

## 7. Add a brand

1. Open **Brands** and fill in **Add a brand**. Pick a starter kit (clinic, real estate, store or general) or copy the setup of another brand.
2. Open the workspace and set the logo and colour in **Settings**.
3. Replace the answers in [brackets] under **AI replies**.
4. Connect WhatsApp and invite the brand's team.
5. For a custom domain, set it in **Settings → Branding** and add it to `DOMAINS` in `.env`.

![A brand's page: going live, AI limit, reports and what their team sees](docs/images/brand.webp)

A copied setup brings groups, hours, stages, topics and rules. Rules arrive switched off, so check their wording first.

**When a brand leaves**, open their page. **Export everything** gives spreadsheets and files, and **Delete brand** removes them for good. Backups keep a copy until they are replaced.

**To let a colleague manage every brand**, add them under **Brands → Company admins**. They need an account first. Access starts once they have used the link you get to choose a new password.

## 8. Keep it running

| Task | Command |
|---|---|
| See logs | `docker compose logs -f web worker` |
| Check health | `curl localhost:3200/api/health` |
| Back up now | `./scripts/backup.sh` |
| Back up every night | `crontab -e`, then `30 2 * * * cd /path/to/whatsapp-crm && ./scripts/backup.sh` |
| Practise a restore | `./scripts/drill.sh` |
| Restore | `./scripts/restore.sh 20261226-023000` |
| Upgrade | `git pull`, then `./scripts/upgrade.sh` |
| Reset a password when nobody can sign in | `./scripts/reset-password.sh person@example.com` |

### Backups

Backups are checked after they are written, and the script says FAILED if anything is wrong. It removes its own backups older than 14 days but always keeps the newest 7. Change that with `KEEP_DAYS`.

**Keep a copy on another machine.** Set `BACKUP_TO` in `.env` to a folder on another disk, or `user@host:folder` over SSH with a key that needs no password. Copies there are never deleted, and `.env` is never sent along, so keep that somewhere else safe. Backups hold customers' chats and aren't encrypted, so use an encrypted disk.

**Practise once a month.** `./scripts/drill.sh` restores the newest backup into a temporary database, starts the app on it, says how many contacts and messages it holds, and removes it again. The running app isn't touched and nothing is sent.

### Restore

Put the two backup files in `backups/` and run the restore command with their date. It works on a new install too, once `./scripts/setup.sh` has run. It asks you to type RESTORE, backs up what is there now, and keeps the replaced database until you delete it.

Afterwards broadcasts are paused, messages that were about to go out are cancelled, and everyone signs in again, so customers don't get the same message twice. What must not go back in time is carried over from the replaced database: STOPs, staff who left, changed passwords, and removed API keys, webhooks and phones. It prints who to check. If the old database can't be read, it tells you to check these by hand.

Restoring on another server needs the `.env` the backup was made with. If the key is a different one, the script stops before changing anything. If the old key is gone for good, it can go on without it. Then you enter the keys, webhooks and tool headers again, people switch phone alerts on again, and anyone with sign-in codes uses a spare code or a password link.

### Upgrades

`./scripts/upgrade.sh` backs up, builds, starts and checks. If the new version isn't healthy, it goes back to the old one.

### Hear about trouble

Point an uptime checker at `/api/health`. It answers 503 when the database or the worker has stopped. Set `ALERT_URL` in `.env` to a Slack or Google Chat webhook, then run `docker compose up -d`. The app reports a stopped database or worker, a full disk, late backups, and failed backups and upgrades there. The **Brands** page shows the same, and company admins are alerted when disk space runs low or a backup is over two days old.

Disk use over a year: old images can go with `docker image prune`, and replaced databases with the `dropdb` line that a restore prints.

## 9. If something goes wrong

| What you see | What to do |
|---|---|
| No messages arrive | **Settings → WhatsApp → Is it working?** Then check the webhook in Meta, and that you subscribed to `messages` |
| "Customer messages are being refused" | The app secret doesn't match. Copy it again from Meta → App settings → Basic |
| "The background worker isn't running" | `docker compose up -d worker`, then look at its logs |
| You can only send a template | The customer last wrote over 24 hours ago. This is WhatsApp's rule. Choose **Reply window closing** in the inbox to catch chats before that |
| The AI hands over too often | Add the missing answers under **AI replies**, or choose a more capable model |
| No alerts in the phone app | **Settings** in the app says what is missing. See [alerts while the app is closed](mobile/README.md#alerts-while-the-app-is-closed) |
| No phone alerts from the website | They need HTTPS. On an iPhone, open the app from the home screen |
| Voice notes don't record | The microphone needs HTTPS too |
| Someone lost their sign-in codes | Send them a password link from **Settings → Team**. It also turns their codes off |
