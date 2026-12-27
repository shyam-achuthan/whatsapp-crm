# What WhatsApp CRM does

Every feature, with pictures. To install it, see [SETUP.md](SETUP.md). For a short overview, see the [README](README.md).

- [The idea](#the-idea)
- [Dashboard](#dashboard)
- [Inbox](#inbox)
- [Nobody waits](#nobody-waits)
- [Contacts](#contacts)
- [Pipeline](#pipeline)
- [Bookings](#bookings)
- [Leaderboard](#leaderboard)
- [Team results](#team-results)
- [Where customers come from](#where-customers-come-from)
- [Broadcasts](#broadcasts)
- [Automation](#automation)
- [AI replies](#ai-replies)
- [Your own tools](#your-own-tools)
- [Settings](#settings)
- [Your account](#your-account)
- [Phone app](#phone-app)
- [Running many brands](#running-many-brands)
- [API and webhooks](#api-and-webhooks)
- [Safety and privacy](#safety-and-privacy)
- [Limits worth knowing](#limits-worth-knowing)

## The idea

Most tools treat "who has this chat" as one thing. Here it is three:

| | What it is | When it changes |
|---|---|---|
| **Number** | The WhatsApp number the customer wrote to | Never, unless the number itself fails |
| **Owner** | The person the customer deals with | Only when someone transfers the customer |
| **Handler** | Who has to reply right now | By itself, whenever the owner can't |

So when Rahul covers for Priya, the reply leaves from Priya's number. The team sees "Rahul for Priya", and the customer goes back to Priya afterwards.

**Who can do what**

| Role | Can |
|---|---|
| Agent | Answer chats, and use contacts, the pipeline and bookings |
| Group lead | Also see every chat and the results of their group |
| Admin | Everything in the brand, except managing owners |
| Owner | Everything in the brand |
| Company admin | Every brand |

## Dashboard

**Admins** see what needs them now, last week against the week before, response times, messages per day and the pipeline. **Download**, beside last week's figures, gives the rows behind them.

![The admin dashboard](docs/images/dashboard.webp)

**Agents** see their own work: who is waiting, today's visits, follow-ups, their target and their points.

![An agent's dashboard](docs/images/dashboard-agent.webp)

- **Next chat** opens the most urgent one.
- **Finish shift** hands waiting chats to available colleagues and stops new ones.
- **Follow-ups** due today come with one phone alert each morning. If someone is away, theirs go to their cover, or to the admins.

## Inbox

![A chat covered by a colleague, with a private note and a reply target](docs/images/inbox.webp)

The coloured label shows how long is left to reply, or how late the reply is. A note under the header says when you are covering for someone.

**Find chats** by name or words, or filter: Open, Needs a person, Mine, Late, Reply window closing, Broadcast replies, Not delivered, Closed.

**In a chat you can:**

| Button | What it does |
|---|---|
| **Note** | Writes something only your team sees |
| **Attach**, **Voice note** | Sends a file, or a recording you can listen to first |
| **/** | Inserts a quick reply. It can carry a file, such as your price list |
| **Catch me up** | Sums up a long chat. Needs an AI key |
| **More time** | Tells the customer when to expect an answer. The clock runs to that moment |
| **Send later** | Sends at a time you choose |
| **Tools** | Looks things up in your own systems |
| **Book** | Plans a visit, or an order to confirm |
| **Follow up** | Reminds you on a day you choose |
| **Call** | Records that you called and what came of it |
| **Template** | Sends an approved template after the 24-hour window has closed |
| **No reply needed** | Stops the clock when a message needs no answer, such as "thanks" |

The customer's local time is shown beside their name.

**Many chats at once:** press **Select** above the list, then hand them over or close them. Customers aren't messaged.

**Keyboard:** N next chat, H hand over, C close or reopen, P private note, S search. Each person can turn these off under **Help**.

**After closing a chat**, tap what it was about. It's optional, and Team results shows the counts. A group can also ask the customer whether it was solved. "No" opens the chat again.

## Nobody waits

![Handing over a chat, for now or for good](docs/images/handover.webp)

**When you hand over**, choose **Cover for now**, where the customer returns to their owner later, or **Transfer the customer**, where the new person becomes the owner. The note is only for your team.

**When someone doesn't answer in time**, this happens by itself:

1. The chat moves to the next available person in the group.
2. If they miss it too, it moves on again.
3. If the whole group misses it, it goes to the group you chose for that, then to the admins. The customer gets one message saying sorry for the wait, if you wrote one.

**It also covers:**

- **Leave.** Chats go to the cover you chose, or whoever is free. Customers come back to their owner afterwards.
- **Working hours.** People become Available and Away by themselves.
- **Offline colleagues.** A group can skip people who aren't signed in.
- **Someone leaving the team.** Their customers go to whoever you choose.
- **A blocked number.** **Move waiting** continues each chat from a working number with a template. Everyone keeps their person and their place.

A short "one moment" doesn't count as an answer.

![Groups, with their people, numbers and reply targets](docs/images/groups.webp)

## Contacts

![The contact list with tags and consent](docs/images/contacts.webp)

- **Import** shows what will happen first: new, already here, opted out and unusable rows. Nothing is saved until you press Import. The file can bring open deals, past sales, owners and proof of consent.
- **Consent** is kept for each person. When someone sends STOP, marketing stops at once, even if they are deleted and imported again.
- **Join with another record** when the same customer is there twice. Both numbers are kept, and replies go to the one they last used.
- **When a customer asks for their data**, download everything, or delete them and their files.
- **Time zone** comes from the phone number. Set it by hand if they live elsewhere.

## Pipeline

![The pipeline board](docs/images/pipeline.webp)

New customers can get a deal by themselves. Drag it between stages. Each won deal shows **who won it and who helped**.

**As a table**, sort by any column, choose a stage, and open a deal with one click. Admins can **Export** every matching deal to CSV.

![The pipeline as a table, with export](docs/images/pipeline-table.webp)

**Filter by date** on the board, in the table and in Needs a next step: today, this or last week, month, quarter or year, or your own dates. Then choose which date counts: added, won or lost, or the follow-up. Weeks start on Monday and quarters in January. The view is kept in the address, so you can bookmark or share it.

![A deal, with people, payments and history](docs/images/deal.webp)

On a deal you can:

- set a **follow-up** and what to do;
- record **money received**, with a date for the rest, or **split it into payments**;
- **ask for payment** on WhatsApp. You see the message before it goes. The app only records money, it doesn't take payments;
- **add people**, for example the parent who pays. The deal then shows in their chat too;
- plan a **renewal**, so a won deal opens the next one on its day. **Won, with a next date** lists them.

**Needs a next step** lists open deals with a missed follow-up, or no plan and a week of silence. Hand over several at once.

![Deals that need a next step](docs/images/pipeline-next.webp)

## Bookings

Customers confirm visits and orders with one tap: Confirm, Change or Cancel. They get a reminder before a visit.

![Upcoming visits](docs/images/visits.webp)

Anyone who doesn't answer, or asks for a change, goes on the **To do** list so a person can call.

![The to-do list of people to call](docs/images/bookings.webp)

- **Someone else goes on the visit?** Press **Change**. Both people are told.
- **On the way** tells the customer you're coming. Switch it on in Settings → Bookings.
- **Shopify orders** paid on delivery are confirmed before you send them. The app never cancels an order in Shopify. A person does that, and marks it done.
- Nobody is messaged before 9:00 or after 20:00 on their own clock.

## Leaderboard

![The monthly leaderboard](docs/images/leaderboard.webp)

Everyone starts from zero each month. Set a team goal and a prize. Points come from winning a deal, helping a colleague win, answering a chat someone else missed, covering in time, and answering your own customers in time. Admins choose how many points each is worth.

**It is built to be fair:**

- A win counts once per customer per day, and only if that customer wrote in.
- Taking a colleague's chat without being asked earns no cover points.
- Ordinary replies stop counting after 30 a day.
- A reopened deal loses its points.
- Finished months are frozen.

## Team results

![Conversions, targets and why deals were lost](docs/images/results.webp)

- **Conversions:** who won what, against their target, how long it takes, and why deals were lost.
- **Response times** for each person and group.
- **What customers write about**, and who came back with the same thing.
- **Late right now**, and things worth a look from the last week.
- **Month end** gives a full month at a time, and lists what changed after it ended.
- **Download** gives the rows behind each figure.

Open a person to see their week. Only that person, their lead and admins can. A lead can leave a private note for them.

![One person's week](docs/images/person.webp)

## Where customers come from

![Lead sources, with cost per customer and per deal](docs/images/sources.webp)

Ads and posts that open WhatsApp are filled in by themselves. Enter what you spent to see the cost per customer and per deal.

## Broadcasts

![Creating a broadcast and choosing who gets it](docs/images/broadcast-new.webp)

Send one approved template to many people. **Only people who agreed are ever included.** Choose by tag, last contact, past purchases or source, leave out anyone messaged recently, and save the choice for next time.

- A picture, video or document can open the message, if the template was made that way in WhatsApp Manager.
- **It can wait for your team.** Choose how many late customers is too many. It pauses above that and carries on by itself.
- Each customer is messaged between 9:00 and 20:00 on their own clock.
- If many messages fail, it stops and says why. Resume it, or send it again only to the people it failed for.

Afterwards you see who replied, who is still waiting, deals won and opt-outs.

![Results of a broadcast](docs/images/broadcast.webp)

## Automation

![Automation rules](docs/images/automation.webp)

A rule starts when a customer writes for the first time, uses a keyword, writes outside business hours, or goes quiet after your reply. It can send a message, buttons or a template, add a tag, or hand over to a person. Rules answer first. If none matches, the AI replies.

## AI replies

![Questions, answers and off-limits topics](docs/images/ai.webp)

The AI answers in the customer's language, from your **questions and answers**, your instructions and the tools you connect. When it isn't sure, or the customer asks, it hands over to a person with the reason.

![A chat answered by the AI](docs/images/inbox-ai.webp)

**You stay in control:**

- **Off-limits topics** always go to a person, for example medical advice or price promises.
- **Try it** answers a test question without sending anything.
- **Check its answers** shows what customers asked and what it sent. Press **Fine** or **Fix**.
- **A monthly limit** can be set for each brand. At the limit, customers get saved answers or a person.
- Switch the AI off in one chat with the switch at the top. It also steps back when a person replies.

### Choose your AI

![Choosing a provider and a model](docs/images/choose-ai.webp)

Use Claude, OpenAI, Google Gemini, Google Vertex AI or OpenRouter with your own key. Only models that can use tools and reach a minimum score are listed, each with an estimated cost.

If you pick a less accurate model, the app says what may go wrong, compares it with a stronger one, and asks you to confirm.

![The warning for a less accurate model](docs/images/choose-ai-lighter.webp)

Saving tests the key, look-ups and answer format first. If the test fails, nothing changes. Your key goes only to the provider you entered it for.

If Claude's safety check declines a request, some models pass it to another Claude model. Anything else goes to a person.

The scores, prices and models are in `web/src/lib/models.ts`. Review them every few months, because providers retire models.

## Your own tools

![A connected shop, with who can use each tool](docs/images/tools.webp)

Connect your shop, stock, orders or bookings through an MCP server. Each new tool starts off. Then choose whether your team, or your team and the AI, can use it.

- **The app fills in the customer's phone number.** Nobody can look up a stranger's order.
- **The AI can only look things up.** Tools that change something need a person to confirm.
- If a tool changes on your server, the AI stops using it until an admin has looked.

[Connecting your own tools](docs/TOOLS.md) explains how, with a demo shop to try.

## Settings

| Page | What is there |
|---|---|
| **Branding** | Name, logo, colour and custom domain |
| **WhatsApp** | Numbers, connection to Meta, and whether it's working |
| **Templates** | Messages approved by Meta |
| **Team** | People, invites, leave, working hours, password links, shared screens |
| **Groups** | Reply targets, members, leads, and who helps when everyone misses a chat |
| **Access** | Who sees which customers, hidden phone numbers, how long chats are kept, activity record |
| **Bookings** | Confirmation and payment messages, Shopify |
| **Tools** | Your own systems |
| **Business** | Hours, time zone, currency, quick replies, pipeline stages |
| **Developers** | API keys and webhooks |

![Branding with a preview](docs/images/settings.webp)

![The team, with invites and leave](docs/images/team.webp)

![Who sees what, and the activity record](docs/images/access.webp)

![Confirmation messages and Shopify orders](docs/images/bookings-settings.webp)

## Your account

![Leave, alerts, PIN and sign-in codes](docs/images/account.webp)

Under your name you can plan leave, turn on phone alerts, set a PIN for shared screens, use sign-in codes from an authenticator app, see where you're signed in, and change your password.

## Phone app

<p>
  <img src="docs/images/app-today.webp" width="31%" alt="Today: who is waiting, visits and follow-ups">
  <img src="docs/images/app-chat.webp" width="31%" alt="A chat with a private note">
  <img src="docs/images/app-alert.webp" width="31%" alt="An alert about a chat that was just handed over">
</p>

An app for Android and iPhone for people who answer customers. Admins still change settings on the website.

| Page | What it's for |
|---|---|
| **Today** | Who is waiting for you, today's visits and follow-ups, notes from your lead, your week, your target and your points |
| **Chats** | The inbox, most urgent first, with the same filters and search as the website |
| **Customers** | Find someone, open their chat, add or change them |
| **Settings** | Available or Away, change brand, alerts, sign out |

In a chat you can:

- send text, photos, files, voice notes, saved replies and templates, and write private notes
- promise an answer by a time, or send a message later
- hand the chat over, just to cover or for good
- close it, or say that no reply is needed, and go straight to the next customer
- read a summary and use a suggested reply, when AI is on
- set a reminder, book a visit, move a deal, or call the customer and note how it went

**Live.** While the app is open, everything updates by itself. A bar tells you when the connection is lost. A reply that didn't get through stays on the screen with **Try again**, and is never sent twice. If a colleague answered just before you, the app asks first.

**Alerts.** With the app closed, you hear about new messages, chats given to you and replies that are due soon. A locked phone doesn't show who the customer is, unless an admin turns on **Show customer names in phone alerts** under **Settings → Access**. This needs a [one-time setup](mobile/README.md#alerts-while-the-app-is-closed).

**Private.** Chats aren't saved on the phone. A lost phone can be signed out from the website, and its alerts stop too.

**Your brand.** The name, icon, colours and server are chosen when the app is built. [Build your own](mobile/README.md).

## Running many brands

The company runs the install. Each brand has its own workspace, and brands never see each other.

![All brands](docs/images/brands.webp)

**Brands** shows what needs attention, setup progress, late chats, paid messages and AI use, plus whether messages are being processed, the last backup and disk space.

![One brand's page](docs/images/brand.webp)

For each brand you can limit AI use, hide pages they don't need, share reports, suspend it, export everything or delete it.

**Monthly reports** are shared by private link once the month is over. Write a note for each brand, then share them together.

![A brand's monthly report](docs/images/brand-report.webp)

**People** lists everyone who can sign in, in every brand. **Reset password** makes a link for them to choose a new one.

![Everyone, in every brand](docs/images/people.webp)

## API and webhooks

Add contacts and leads, send messages, create deals and bookings, and record payments from your website, n8n or another system. Webhooks tell your systems about new messages, handovers, deals and bookings. Repeating a request with the same key never does the work twice. See the [API guide](docs/API.md).

## Safety and privacy

- **Brands are kept apart.** Every request is limited to one workspace.
- **Agents see their groups**, only their own customers, or everyone. You choose. Phone numbers can be hidden from them.
- **An activity record** shows who opened, exported or changed what. It is kept for one year.
- **Keys are encrypted** and left out of exports.
- **Sign-in codes** can be required for admins.
- **Old chats can be deleted** by themselves after a number of months.
- **Shared screens** use a PIN, lock when idle, and never give admin rights.
- With AI on, customers' messages, your saved answers and look-up results are sent to the provider you chose.

## Limits worth knowing

- WhatsApp allows free-form replies for 24 hours after the customer's last message. After that, only an approved template.
- If a number is blocked, another number can continue the chat, but the customer sees a different number and it must start with a template. If Meta blocks the whole business account, all its numbers stop.
- When a group signs its messages, the owner's first name is shown even if a colleague is covering. Turn this off in Settings → Groups if you prefer.
- For countries with several time zones, a customer's local time is a guess, and the chat says "About".
- Tool servers that need OAuth or run as a local command (stdio) aren't supported.
- In the phone app, alerts for a closed app haven't been tried with a real Firebase project yet. Voice notes from customers may open in another app on older iPhones.
- Tested against stand-ins for Meta, the AI providers and Shopify, not yet with real accounts.
