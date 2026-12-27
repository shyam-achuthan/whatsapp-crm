# Product plan: self-hosted, white-label WhatsApp CRM

Source: `dhxlqxcx-bl-free-open-source-whatsapp-crm…pdf` (an Instagram reel promo by @theautomationguy.ai, exported 26 Dec 2026).
The reel never names its repository, so this is an original implementation of the *described product*, not a port.

## 1. Problem and bet

Small businesses in India sell and support over WhatsApp from one phone. The tools that fix this cost about $200 a month
(the reel's number). The bet: a company can self-host one install, rebrand it per brand, and sell it to clinics,
estate agents and shops.

## 2. Users

| Persona | Job to be done | Role in the system |
|---|---|---|
| **Agency owner** (the buyer) | Launch a branded CRM for a new brand in minutes; keep clients isolated | Company admin |
| **Client owner** (clinic, broker, store) | Never lose an enquiry; see pipeline and results | Workspace owner / admin |
| **Agent** | Answer fast; take over when the AI should not answer | Agent |
| **End customer** | Get a quick answer, in their own language; reach a human on request; opt out | WhatsApp user |

## 3. Requirements traced to the PDF

| # | What the PDF says or shows | What we build |
|---|---|---|
| R1 | Meta's official WhatsApp Business API | Cloud API client, signed webhooks, templates, media, 24-hour window enforcement |
| R2 | Shared inbox | Live inbox: filters, assignment, private notes, quick replies, delivery ticks |
| R3 | Team management | Owner / admin / agent roles, invite links |
| R4 | Contact management | Contacts with tags, notes, opt-in status, CSV import and export |
| R5 | CRM pipeline (New → Talking → Won, with values) | Drag-and-drop board, custom stages, deals created from new enquiries |
| R6 | AI auto replies ("Weekend pe delivery hai?" → "Haan!") | Claude answers from the brand's FAQs, in the customer's language |
| R7 | Per-chat "AI on" toggle; "Kisi se baat ho sakti hai?" | Toggle on each chat; AI hands off to a person and stops |
| R8 | Chatbot automation | No-code rules: trigger → actions, including no-reply follow-ups |
| R9 | Bulk broadcasting, 1 message → many ✓ | Template broadcasts to tagged, opted-in contacts, with live delivery counts |
| R10 | Rebrand screen: brand name, logo, colour swatches, live preview | Same screen; also custom domain per brand and a branded login page |
| R11 | Sell to clients: Clinic, Real estate, Store | Multi-tenant workspaces, one-click vertical starter kits |
| R12 | Your data, 24×7, self-hosted | Docker Compose, Postgres, automatic HTTPS option, backup command |
| R13 | Project idea: n8n lead follow-up | REST API, signed outgoing webhooks |
| R14 | Editor's note: free software is not free to run | Company page and dashboard: billable Meta messages and AI tokens per brand |

## 4. Product decisions

1. **Simulator mode is the default connection.** Meta onboarding takes days; a company has to demo today. A simulated
   customer goes through the same processing code as a real webhook.
2. **Handoff is a product guarantee.** The AI must choose "reply" or "hand off" as structured output. On error, refusal,
   missing knowledge or a request for a person, it hands off. It never guesses.
3. **Opt-in is enforced in code.** Broadcasts can only reach `opted_in` contacts, and `STOP` opts out instantly. This protects
   the brand's Meta quality rating, which is the asset that matters most.
4. **Identity is not a phone number.** Since 2026, Meta omits the phone number for customers with a username and sends a
   business-scoped user ID instead. Contacts are matched on either.
5. **No Redis.** The job queue lives in Postgres, so there is one stateful service to run and back up.
6. **Each brand can bring its own Claude key**, so AI cost lands on the right bill.

## 5. Out of scope for v1

Billing/subscriptions, visual flow-chart bot builder, WhatsApp calling, Instagram/Messenger channels, Meta Embedded Signup
(needs Meta partner review), native mobile apps, sending email (invites are links you share).

## 6. Success measures (all on the dashboard)

On the dashboard: median first response time, share of conversations handled without a human, enquiry → won conversion, chats waiting for a human. On Broadcasts: read rate.

## 7. Risks

| Risk | Mitigation |
|---|---|
| AI says something wrong | Grounded in FAQs only, handoff default, per-chat and global off switch |
| Client's number gets flagged | Opt-in enforcement, STOP handling, send-rate limit |
| One brand sees another's data | Every query is scoped by workspace; covered by tests |
| Duplicate or lost messages | Webhooks stored first and de-duplicated by message ID; ambiguous sends are never blindly retried |
| Token leak | Meta and AI keys encrypted at rest (AES-256-GCM) |
