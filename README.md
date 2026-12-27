# WhatsApp CRM

A self-hosted, white-label CRM for WhatsApp, built on Meta's official Cloud API. Run it on your own server, and give each brand its own branding, team, numbers and data.

**No customer is left waiting.** If the person who looks after a customer can't answer in time, a colleague gets the chat. The reply still leaves from the same number, so the customer sees one conversation.

![The inbox: Rahul covers a chat for Priya, and the customer still sees Priya's number](docs/images/inbox.webp)

**[What it does](DOCS.md)** · **[Set it up](SETUP.md)** · [API](docs/API.md) · [Connect your own tools](docs/TOOLS.md)

## Try it in a few minutes

You need Docker.

```sh
git clone https://github.com/shyam-achuthan/whatsapp-crm.git
cd whatsapp-crm
./scripts/setup.sh you@example.com   # creates .env and prints your password
docker compose up -d --build
```

Open http://localhost:3200. A demo store is loaded. In **Inbox**, press **Simulate** to write as a customer. Everything runs as it would for a real message, but nothing is sent. [SETUP.md](SETUP.md) covers the rest, including going live.

## What you get

### Everyone gets an answer in time

Every group has a reply target. When someone misses it, the chat moves to the next available person, then to another group, then to the admins. Leave, working hours and shift ends are covered too. [More](DOCS.md#nobody-waits)

### You see who sold what

A pipeline as a board or a table, with who won each deal, who helped, follow-ups, payments and renewals. Filter by any date and export to CSV. [More](DOCS.md#pipeline)

![The pipeline board, with who won each deal](docs/images/pipeline.webp)

### A team that wants to help

Points each month for winning deals, helping a colleague and covering a chat someone missed. [More](DOCS.md#leaderboard)

![The monthly leaderboard with a team goal](docs/images/leaderboard.webp)

### AI replies you control

Choose Claude, OpenAI, Google Gemini, Google Vertex AI or OpenRouter, with your own key. The app shows how capable each model is and warns you before you pick a weaker one. The AI answers from what you wrote, looks things up in your own systems, and hands over to a person when it isn't sure. [More](DOCS.md#ai-replies)

![Choosing a model, with a warning about a less accurate one](docs/images/choose-ai-lighter.webp)

### Visits and orders that get confirmed

Customers confirm with one tap. Anyone who doesn't answer goes on a call list. [More](DOCS.md#bookings)

![Upcoming visits and whether customers confirmed](docs/images/visits.webp)

### Many brands from one place

See which brand needs attention, set AI limits, share monthly reports, and add a new brand from a starter kit. [More](DOCS.md#running-many-brands)

![All brands, with setup progress, late chats and usage](docs/images/brands.webp)

### It works on a phone

<p>
  <img src="docs/images/phone-inbox.webp" width="31%" alt="Inbox on a phone">
  <img src="docs/images/phone-chat.webp" width="31%" alt="A chat on a phone">
  <img src="docs/images/phone-leaderboard.webp" width="31%" alt="Leaderboard on a phone">
</p>

**And also:** broadcasts to people who agreed to them, automation rules, lead sources and ad costs, team results, shared screens with a PIN, an activity record, hidden phone numbers, Shopify order confirmation, a REST API, webhooks, tested backups, and upgrades that go back by themselves if they fail.

The people, brands and numbers in these pictures are made up.

## How it's built

Next.js 16, Postgres 17 and Docker Compose. No Redis or other services.

```
Meta → webhook → queue in Postgres → worker → contact, chat and deal
                                            → automation rule, else AI, else a person
                                            → send queue → Meta
```

```
src/app          pages, server actions, API routes
src/lib          the engine: inbound, outbound, clock, routing, ai, tools, bookings, broadcasts, queue
src/worker       background worker, migrations, demo data, demo shop
migrations       SQL, applied in order on start
tests            unit, engine, every server action and API address, and random-step tests
```

To work on it you need Node 22.12 or later. `npm test` runs every check against a throwaway Postgres and a fake Meta server. [CLAUDE.md](CLAUDE.md) is the project guide: structure, rules and conventions. The [product plan](docs/PRD.md) and [roadmap](docs/ROADMAP.md) explain why it works the way it does.

## Before you rely on it

- It has been tested against stand-ins for Meta, the AI providers and Shopify, not yet with real accounts. Try each connection with a test number first.
- WhatsApp allows free-form replies for 24 hours after the customer's last message. After that, only an approved template.
- The software costs nothing to download, but running it does: hosting, Meta's charges for template messages, and AI usage.

Found a security problem? [SECURITY.md](SECURITY.md) says how to report it privately, and how to run the app safely.

## Licence and credit

Open source under the [Apache License 2.0](LICENSE). Anyone can use it, change it, sell it and put their own brand on it, for free.

If you share a copy or a changed version, keep the credit:

- Include the [LICENSE](LICENSE) and [NOTICE](NOTICE) files, which name the author and link to this project.
- Keep the copyright notices, and say which files you changed.

If you run it for your customers without sharing the code, a credit is not required, but it is welcome:

> Built on [WhatsApp CRM](https://github.com/shyam-achuthan/whatsapp-crm) by [Shyam Achuthan](https://github.com/shyam-achuthan)
