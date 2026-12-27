# Roadmap: no customer left waiting

## The problem

A business has several WhatsApp numbers and several people. Riya writes to Priya's number. Priya is on a call, on leave, or has quit.
Today Riya waits. She doesn't know or care about shifts; she sees a business that stopped replying.

**Goal:** every message gets an answer within the promised time, whoever is available, and the customer sees one continuous conversation.

## The idea: three things that used to be one

| | What it is | When it changes |
|---|---|---|
| **Number** | The WhatsApp number the customer wrote to | Never, unless the number itself fails |
| **Owner** | The person the customer deals with | Only when someone deliberately transfers the customer |
| **Handler** | Who has to reply right now | Automatically, whenever the owner can't |

So when Rahul covers for Priya, the reply leaves from Priya's number and, if the group signs its messages, under Priya's name.
The team sees "Rahul for Priya" and every step is on record.

## Scenarios

| What happens | What the system does | Phase |
|---|---|---|
| Customer writes to one of several numbers | Goes to that number's owner, or the best person in its group. Replies always use the same number | 1, 2 |
| Owner is offline, but a colleague is online | Colleague gets it straight away | 2 |
| Agent needs to hand over | One step, with a note. "Cover for now" or "transfer the customer" | 2 |
| Agent doesn't reply in time | Moves to the next person in the group; again if they miss it too | 3 |
| Whole group misses it | Overflow group, then admins; customer gets a holding message | 3 |
| Night or holiday | Clock pauses outside working hours. AI can answer round the clock | 3 |
| Agent is sick or on leave | Waiting chats move at once, to a named cover if there is one. Customers return to the owner afterwards | 4 |
| Agent leaves the company | Chats and number stay with the business and move to the group | 4 |
| A reply fails to deliver | Chat goes back in the queue instead of being counted as answered | 4 |
| A number is blocked or disconnected | Admins are alerted; continue from another number with an approved template | 4 |
| AI is down or unsure | A person gets it, on the same clock | 3 |
| Server restarts | Queue and clocks live in the database; late messages are already ranked by real waiting time | 3 |

## Phases

1. **Numbers and groups.** Many numbers per business, each with a group and an optional owner. One chat per customer per number.
2. **Ownership and handover.** Owner and handler, automatic assignment, availability, handover notes, history. Personal sign-in and dashboard.
3. **Reply targets.** Targets per group in working hours, countdowns, automatic reassignment, overflow and escalation.
4. **Continuity.** Planned leave with cover, leavers, failed replies, number health and switching.
5. **Speed.** Most-urgent-first queue, "Next chat", desktop alerts, AI catch-up and drafts, response-time reports.

6. **Your own tools.** Connect shop, stock or order systems over MCP. The app fills in the customer's number itself, so nobody can look up a stranger.
7. **Who converted, and the monthly game.** Each won deal shows who closed it and who helped. Points for wins, helping, and covering for a colleague; limits stop people farming easy replies.
8. **Access.** Who sees which customers, hidden phone numbers, an activity record, and a clean exit when someone leaves.
9. **Phone alerts and promises.** Alerts reach people who aren't at a desk. "Need more time" tells the customer when to expect an answer, and the clock runs to that time.
10. **Running many clients.** Health overview, AI spending limits, monthly reports, and upgrades that undo themselves if they fail.
11. **Sources and bookings.** Which ad or person brought each customer. Visits and cash-on-delivery orders confirmed with one tap; anyone who doesn't answer goes on a call list.
12. **Control.** Topics the AI must leave to a person. Shared screens with a PIN. Hide what a client doesn't use.
13. **Better timing.** Send later, saved audiences, a rest between broadcasts, and what each broadcast brought in.
14. **Nobody believes something false.** A cancelled order stays on the list until someone has stopped it. Moving a visit tells the customer. Closing a late chat no longer hides the miss. Drafts, several photos at once, and a phone layout made for replying.
15. **Leads from anywhere.** Portal and website enquiries get an owner and a clock. Calls are recorded. The agency hears about an outage before its client does.
16. **Going live safely.** Connecting WhatsApp clears out the practice people and chats, so no customer waits for someone who doesn't exist. Setup steps only tick after a real message arrives and a real reply is delivered. Broadcasts rest overnight, skip people waiting for an answer, and say why they stopped. STOP outlives a deleted contact.
17. **Better replies, not just faster ones.** A weekly review for each person, with the chats worth reading and private notes from their lead. Search opens the matching message, old history is reachable, and voice notes can be written down. When someone leaves, their open deals get new owners at once.
18. **Nothing lost.** Backups are read back and say when they fail. Restore is one command and never sends old messages again. A broken automation rule can't lose a customer's message. Finishing a shift hands over what's waiting. Shops can stay open past midnight. Several agency admins.
19. **Why they wrote, and what they owe.** One optional tap after closing a chat, so repeat complaints show up. Payments received on a deal, what is still to come, and a morning alert for whoever has to follow up.
20. **Trust.** A forgotten password no longer needs the server. Agency access only starts when the right person has used their link. Owners can check each week what the AI was asked and what it sent, and fix it in place. Saved answers never go to someone who is complaining. New messages are read out for screen readers, and a quick-reply shortcut can't be sent by mistake.
21. **Safe at volume.** A broadcast stops itself when its number is down, the client is suspended or 20 messages in a row fail, and can be sent again to only those it failed for. STOP covers every record of that person and doesn't fill the inbox. A reply that never arrived isn't counted as an answer. On a bad day admins get one count, not an alert per chat. One customer's data can be downloaded, or deleted along with their files.
22. **Catching up.** The dashboard opens with what needs the owner now, and last week next to the week before. Choose many chats and hand them over or close them in one go, without messaging anyone or hiding a late one. Import shows what will happen before it saves, and records who confirmed consent.
23. **Other systems and other branches.** The API can't touch a sale that's already won, obeys unsubscribes, and never sends twice when a call is repeated. Webhooks keep trying for a day, and other systems can read what they missed. Bookings, deals and payments follow the other system's own numbers. A chat handed to another group stays there. Follow-ups of someone on leave go to their cover.

## Phase 24: figures you can check, connections that recover

- **Results that hold up.** A reply that was already late stays late, even if the customer was asked to wait. A miss stays on record when the chat is passed on, and passing it back buys no time. Reopening a chat within an hour puts the waiting customer back on the clock.
- **Sales in one month only.** Correcting a won sale within a week keeps its first date. A deal with payments can't be deleted.
- **The rows behind the figures.** Won deals, money received and replies can be downloaded, chosen exactly as the page counts them. Sales nobody was credited for now show in the total.
- **Worth a look.** Managers see chats closed while the customer waited, late requests for more time, chats taken back, and calls marked as answered. Facts to ask about, never a score.
- **Moving in from another CRM.** The import brings open deals, past sales on their own dates, owners and the original proof of consent. Nobody is alerted, and importing twice doubles nothing.
- **Weak signal.** Many open tabs share one live connection. A dead line is noticed within about a minute, said out loud, and repaired. Forms keep what was typed, and a payment or template can't go out twice.

## Phase 25: go live and stay up

- **Is it working?** Settings → WhatsApp shows what has really been seen: numbers able to send, messages arriving, replies delivered, templates approved. A wrong app secret is named instead of looking like a quiet day.
- **Register a number** from the app. Verifying it in Meta isn't enough to send.
- **Templates are watched.** Admins hear when Meta approves, pauses or rejects one.
- **Never sent twice.** When Meta's answer is lost, the message is marked as unknown and left out of "Send again". When no connection was made, it waits up to 15 minutes and goes out by itself.
- **Recovery.** A worker survives a database restart and, after a crash, takes its own work back at once. Customers' photos and files are tried for about a day.
- **An alarm outside the database.** `ALERT_URL` hears about a stopped database or worker, a full disk, and failed backups and upgrades. An upgrade only counts as healthy once the new worker has proved itself.
- **Sign-in limits** count per address, so a stranger guessing can't lock someone out. Open pages end with their session. Stopping marketing inside WhatsApp counts as STOP.

## Phase 26: stronger sign-in, larger letters

- **Sign-in codes** from any authenticator app, with ten spare codes for a lost phone. Every way in that uses a password asks for the code. A code works once, and ten wrong ones mean a 15-minute wait.
- **Admins can be required to use them.** Until they do, they can answer chats but not open settings.
- **Where you're signed in.** Everyone can see their own devices and sign them out.
- **The activity record** also shows invites, changes to sign-in codes, and agency staff opening the workspace.
- **Larger letters.** Text and icons follow the size set in the browser, and a conversation keeps its room on a short screen. On a phone, the details panel takes the keyboard focus, and Escape closes it.

## Phase 27: nothing slips, and the numbers add up

- **Follow up from the chat.** One tap for tomorrow, 3 days or next week. It goes on the customer's deal, so it shows on its owner's dashboard.
- **Needs a next step.** Every open deal with a missed follow-up, or a week of silence, by person. Give several a new date or owner at once. Automatic messages don't count as contact.
- **Month end.** Payments, won deals, and anything added, edited or removed after the month ended, each as a file to compare with the bank. Payments can't be dated in the future.
- **Monthly targets** per person, shown on their own dashboard.
- **On a phone.** The main pages sit at the bottom of the screen, waiting customers come first, and Next is inside the chat.
- **Restoring a backup never goes back on a promise.** People who said STOP, staff who left, changed passwords and removed keys all stay that way. Unused invites end when someone leaves or changes role.
- **"Delivery unknown" corrects itself** when WhatsApp later reports the message.

## Phase 28: the right person, the right answer, once

- **A typed number isn't proof.** When WhatsApp hides a customer's number, lookups ignore one your team typed in until WhatsApp confirms it. If the real owner of a mistyped number writes in, the wrong record loses it.
- **No double answers.** A keyword rule speaks once a day per chat, and the inbox says when a colleague replied while you were writing.
- **AI can't hold up the queue.** One busy client never takes every slot, and a chat that goes round in circles goes to a person.
- **A dead number, handled in one step.** Everyone waiting on it is moved to a working number with a template, keeping their person and their place.
- **A client can leave cleanly.** Export everything, then delete the client.

## Phase 29: kinder to the team

- **Broadcasts wait.** A broadcast pauses while more customers are late than you allow, tells admins once, and carries on by itself.
- **Keyboard shortcuts** in the inbox, listed in Help.
- **Start a client from another one.** Groups, hours, stages, topics and rules are copied. People, customers, answers, keys and tools never are, and rules arrive switched off.
- **Full-height pages** no longer lose their bottom edge when a notice is showing, and the phone chat header shows the name.

## Phase 30: exact promises, on the customer's clock

- **An exact time.** "Need more time" also takes a date and time, and the reply clock runs to it.
- **Their time.** A customer in another country is messaged between 9:00 and 20:00 on their own clock: broadcasts, scheduled messages, booking questions and automatic follow-ups. The chat shows what time it is for them. Bookings say whose time is meant.
- **Payment plans.** Split what's still to come into dated payments. Money counts towards the earliest one, and the owner is reminded of each amount, not the whole balance.
- **Calling off a visit** can tell the customer straight away, or says that someone has to call.
- **Nothing lost quietly.** A file that didn't arrive is reported even if a message followed. Closing a chat stops if the customer has just written. Text typed with a sound is sent. An old Confirm button can't confirm a new time. Two answers pressed together become one, and the second person is asked. A colleague's follow-up isn't replaced without asking.
- **Deals keep an owner.** Transferring a chat takes only that person's deals. When someone leaves, each deal goes to whoever has the customer, or is shared in the group, and admins hear about the rest.
- **A stuck worker restarts itself** in about a minute and a half.
- **Every button is tested.** The tests press each server action, then try them as another client's owner and as an agent.

## Phase 31: dates that hold, and a voice

- **Voice notes.** Press Voice note, speak, listen, send. The customer gets a real WhatsApp voice note. Browsers only allow the microphone on HTTPS or on the computer itself.
- **The next deal opens itself.** When a policy, service or yearly order is won, choose the day for the next one. It opens that day with the same customer, value and owner.
- **A date someone chose is never replaced without asking**, including your own. With several deals, you choose which one a follow-up is for.
- **Told, or still on the list.** When we cancel a visit and can't message the customer, it stays under To do in Bookings until someone presses They know.
- **Raising a deal's value** no longer loses the last payment reminder.
- **One customer's deals stay with one person** when someone leaves.
- **Two people sending the same template** get the same question as two people writing the same answer.
- **Old deals open from a link**, however long ago they were won. Everything due today is listed, not only the first 20. Hidden numbers stay hidden in deal names. Late visits are reminded about before 20:00.

## Phase 32: the whole family on one deal

- **Several people on a deal.** Add a parent, a partner or whoever pays, each with their own number and chat. The deal shows beside every one of those chats, and whoever looks after one of them can open it.
- **One quiet clock.** A message from any of them counts as contact, and everyone who replied to them is suggested for credit.
- **Ask for payment.** One button on a deal with a payment date. It picks the person who pays, shows the exact words, and sends when you press Send. It says so if a colleague asked in the last three days. It never goes out at night, and never by itself.

## Phase 33: fair mornings

- **The night's queue is shared.** Whoever comes in first is given everything that waited. When a colleague follows, they get their own customers back and a fair share of the rest, most urgent first. The two chats someone is most likely reading stay put, and so does anything answered, promised or handed over by a person. A new customer belongs to whoever actually takes them.
- **Weekly hours.** Set them per person, or for many at once. People become Available at the start and Away at the end. Switching by hand still works until the next start or end, and leave always wins.
- **Back early from leave.** The switch says "On leave" and offers to end it. Before, it said Available while no chats came.
- **Payment reminders that fail** tell the person who sent them, and the next colleague no longer reads "already asked". The reminder goes from the chat of the person asking, not simply the latest one.
- **Renewals keep the whole family**, and a list shows every won deal with a next date.
- **Smaller repairs.** Speaking keeps a shared screen awake. A recording can't be lost by opening a note. Follow-up alerts reach people on late shifts, without a false alarm to admins. A finished instruction doesn't come back on a later follow-up.

## Phase 34: closing well, and fast with a full database

- **Was this solved?** An admin can turn on a question per group. It goes out two minutes after someone who helped closes the chat, by day, inside the free 24 hours, and at most once a week per customer. "Yes" leaves the chat closed. "No" brings it back to its owner. Results show per group, never per person.
- **Shared screens empty the queue.** After their own customers, Next also offers those of colleagues who locked the screen and left.
- **Close, next.** On a phone, one button closes an answered chat and opens the next one. If the business records what chats were about, it only closes, so that question still gets answered.
- **Speed.** Loaded with 60,000 chats, 1.2 million messages and 30,000 open deals, on one machine: the pipeline did not open within a minute and now takes 0.3 seconds, an agent's dashboard went from 1.7 to 0.1, and searching for an uncommon word from 3 to between 0.2 and 0.5. Words that appear in almost every message still take about 3 seconds.

## Phase 35: the right person keeps the customer

- **Returning customers go to their owner**, not to whoever covered last time. The person holding a chat is told when the AI passes it to them. Sharing the morning queue never takes a customer someone was given by a colleague, or has phoned.
- **Change who goes on a visit**, and when, in one form. Everyone affected is told: given, moved, no longer yours, cancelled. Setting leave lists the visits that fall in it.
- **Files on quick replies**, such as a price list. Typing the shortcut attaches it.
- **Promises fit WhatsApp's rules.** A time after the 24-hour window closes can't be promised. "No answer" on a call gives two more working hours, not two hours of the night.
- **Under load.** With 500 chats overdue at the same moment on the large test database, the background worker reassigned all of them within 12 seconds, evenly over ten people. When idle it used under 2% of one processor core.

## Phase 36: one person, one record

- **Join two records** of the same customer, from Contacts, by an admin. You see what moves before it happens, and it can't be undone. Chats, deals and bookings come together. If one side was late for an answer, it stays late.
- **Every number is kept.** Each chat replies to the number the customer last used in it. Writing from either number never starts a second record, and STOP from one covers both.
- **Pictures, videos and documents in templates**, for broadcasts and single chats, now or scheduled. The file is uploaded to Meta once, not once per person. Templates like this are created in WhatsApp Manager and synced.
- Nothing is joined automatically. A wrong guess would show one customer's chat to another.

## Phase 37: before the window closes

- **"Window closes in 2 hr"** shows on a waiting chat during the last four of WhatsApp's 24 hours, while a normal reply still works. An inbox filter lists them, soonest first.
- **A file kept with a template**, so booking questions, reminders and rules can use templates that open with a picture, video or PDF.
- **Joining from the chat.** Admins join two records where they notice it. Everyone else can tell an admin.
- **All client reports on one page**: every client's month side by side, a note for each, shared together. Notes can be started before the month ends.
- **Visits:** giving one to someone on leave is pointed out. Saving an old form no longer undoes a colleague's change or tells the customer the same time again. When someone leaves the team, whoever gets their visits is told.
- **A forgotten file is mentioned.** Files can't be kept with an unsent reply, so the chat names the one to attach again.
- **Fixed after joining records:** a number typed by hand can't replace the one WhatsApp gives, and a known phone number always stays the main one.

## Phase 38: visits at scale

- **Find a visit.** Bookings can be narrowed to a person and a day, past days included, and long lists no longer stop at 200.
- **On the way.** For businesses whose people go to the customer (off until chosen in Settings, Bookings). One tap tells the customer who is coming, once per visit. It doesn't count as an answer, so a question they asked keeps its clock.
- **Templates say what uses them**, so removing or replacing a kept file isn't a guess.
- **Taking over from someone who left** now brings an alert about waiting customers as well as visits.
- **Fixed:** an open Change form could still undo a colleague's change after the page refreshed by itself (missed in phase 37). A file or time chosen while the last message was leaving was dropped. "Export everything" left out joined customers' other numbers and files not yet sent. A note could show agents another customer's whole number.

## Phase 39: works for everyone

- **Keyboard and screen readers.** Filters wait for a "Show" button when used by keyboard, so moving through the choices doesn't reload the page. Focus stays in place after a row is dealt with. Messages about what happened are read out, inside dialogs too.
- **Read, sent and failed** are said in words, not only shown as ticks. Every page has its own title.
- **Any brand colour stays readable.** Buttons and tags are made slightly darker or lighter when the chosen colour would make their text hard to read. Tested on thousands of colours.
- **Zoomed in or on a small screen**, bars give way so the content keeps its room.
- **Keyboard shortcuts can be turned off** under Help, for people who use voice control.
- Checked by reading the code, by tests and in Chrome. Nobody has used it with a real screen reader yet.

## Phase 40: nobody keeps a way in

From a security review of our own code. No way in was found for an outsider or for another client. These gaps were inside a team, and are closed:

- **Someone who leaves or loses admin rights** also loses the invite links they made. Whoever removes them decides whether their API keys and webhooks are deleted or kept. Settings, Developers shows who made each one. Keys and webhooks from before this version have no name on them.
- **Sign-in codes cover agency rights.** If any client requires codes for admins, an agency admin needs them too before opening Clients or exporting a client's data.
- **Hidden numbers can't be found by guessing.** Searches by number are limited and written in the activity record.
- **Shared quick replies** can be added by anyone, but changed or deleted only by an admin.

## Phase 41: a fair turn

- **Whoever gets a chat in the middle of a wait has time to answer it**, when a shift ends, someone goes away, or the AI gives up. The promise to the customer doesn't move, and each person gets this once per wait.
- **Misses are only counted against someone who was there.** Not a person whose day is over, and not while the AI had the chat.
- **In time and median reply** now count from when a person got the chat, in Team results, their week, their dashboard and the leaderboard. Before, rescuing a colleague's late chat counted as late for the rescuer. Group and business figures still show how long the customer really waited. A promise counts for whoever made it.
- **A reply can't answer a question its writer hadn't seen.** A message that arrives as someone presses Send gets its own clock.
- **"We're closed" also reaches people whose chat is with a person**, once a night. It answers nothing, so the clock keeps running.
- **Reminders that survive a "thanks".** A scheduled template can go out even if the customer wrote in between. It is still kept back while they wait for an answer.
- **Others on the same deal** show above the chat while they are waiting or were just answered, so two parents don't get two answers.
- **From a tool's result, add single lines to your reply.**
- **Fixed:** the customer's own person is asked before others when a stand-in drops out. Follow-up alerts reach night staff during their shift. "In the morning" works after midnight. Winning a deal offers to keep its follow-up. Scheduled messages of someone who left go to whoever takes over. "Chat" in Contacts opens a chat you may see.

## Phase 42: the bill and the night

- **The AI limit counts everything.** Tokens from calls that failed half way, catch-ups and tests were partly missing. Now each use is written down in one place, and any of them can set off the 80% and 100% alerts. The limit can be set while adding a client.
- **At night, no more "shortly".** When a chat is passed to a person outside opening hours, the customer gets the away message, once a night. Without an away rule, the standard wording says you're closed. Wording you wrote yourself stays.
- **Admins hear when a tool server stops answering** after three failures in a row, and once more when it's back. Each server's list of tools is read once a day, so a changed tool is noticed before a customer meets it. The daily look never removes a tool.
- **The dashboard names the stuck deals**: how many need a next step, what they are worth, and whose they are. Last week's winners are named under the week's figures.
- **Paid WhatsApp messages per client** this month, on the Clients page.
- **Figures that add up.** Sales and replies by people who left have their own row. A sale from a month that has ended can't be deleted, only moved to Lost, which shows in that month's changes. A rule that couldn't send anything no longer counts as run.
- **Fixed:** a lead sent by API to a number typed with spaces was refused. "Rs.45,000" was refused on import. A sound sent together with a promise ended the wait. A page that refreshed itself used up someone's number searches. Whoever took over a leaver's waiting chats had no fair turn. Their scheduled messages could be held back. An unanswered call counted as a broken promise for the colleague who helped. Editing a scheduled message could lose its text. A new deal owner wasn't told.
- **A simulation of untidy days** now runs with the tests: hundreds of random messages, replies, absences and handovers, checking after each step that no waiting customer is forgotten, no promise moves by itself and nobody away is blamed. We broke the code on purpose in three ways to see that it notices.

## Phase 43: good on a phone, good for a group lead

- **Leads look after their group.** When everyone in a group has missed a customer, that group's leads are told too, not only the admins. On a colleague's results page a lead can set them Away or Available and add leave with someone to cover. The colleague is told. Leads get no other admin rights, and can't do this to an admin.
- **A reply survives a closed app.** Half-written replies and notes stay on that person's own device for a day, along with whether they were already sent, so a photo sent on a weak connection can't go out twice. Signing out clears them. Shared screens never store them. Coming back to the app shows what's new at once.
- **Broadcast replies stand apart.** A chat that is answering a broadcast carries its name until someone replies, and the inbox can show only those. Reply times and order don't change.
- **Two people can edit one customer.** Only the fields a person changed are saved, so a page left open can't undo a newer STOP, tag or note.
- **Webhooks don't wait for each other.** Each address gets one call at a time, so one dead server no longer slows everyone else's.
- **For other systems:** a `contact.consent` event, payments for a known `ref` without naming a stage, new prices for a booking until the customer has been asked, and `conversation.assigned` in every case.
- **Also:** "this is my answer" for a short reply the system took for "one moment"; the older wait counts when a customer waiting on two numbers is moved to one.

## Phase 44: less in the way

- **No reply needed.** "Ok, thank you" used to leave a clock running, and closing the chat was the only way out. One press stops the clock and the chat stays with whoever has it. It can be taken back for an hour, and then the promise to the customer and everything else about the wait is as it was. Reopening a chat you just closed now works the same way. A wait that was already late still counts, and leads see who decided it and how often.
- **Visits can be changed or cancelled from the chat**, in Details, where the angry customer is.
- **One person for both parents.** When someone is added to a deal, their chat can go to the deal's owner in the same step.
- **One alert each morning** for admins who want it, at 9:00: who is waiting too long, deals without a next step, and how much was answered in time yesterday. Off unless switched on under Your account.
- **Leads hear as soon as their group is out of people**, even when someone outside it takes the chat.
- **Fixed:** moving or cancelling a visit from the list counted as the answer to an unrelated complaint. The first person to answer an AI chat didn't get its deal. "Book" and "Add deal" pressed again after a lost connection did it twice. Undoing your own change to a customer's details was ignored. A visit's place could be changed by API after the customer had confirmed it. A chat opened above its newest message when photos loaded late.
- **Clearer words** where a new colleague looks first: empty searches, being Away, and pages that don't load.

## Phase 45: a restore you can trust

- **Restoring on a new server works.** It used to compare the backup with the new server's own empty database, find none of the people in it, and lock everyone out. Found by reading, then checked with real restores in a separate copy: a new server, the same server, a wrong key and a lost key.
- **What was removed stays removed.** A deleted webhook no longer comes back with a backup and sends customers' details to an old address. Someone who left gets no customers and no phone alerts, even if the backup still has them.
- **A wrong `.env` is noticed before anything changes.** If the old key is really gone, the restore can go on without it and lists what to enter again.
- **`./scripts/drill.sh`** proves the newest backup restores, in a temporary copy that can't send anything.
- **Someone hears when backups stop.** Before, a nightly job that never ran only showed on the Clients page.
- **Search all deals** by customer, company, title, reference or number, however old. An accountant with a payment can find where it belongs.
- **Next order date.** When a returning customer buys again, one press sets the next deal to the same gap as last time.
- **Fixed:** a sale from a month that has ended could be moved to Lost and then deleted without a trace. A deal left open in one window undid a colleague's change to its owner or value. A booking could be cancelled twice, and the parcel to stop left the list. "Add person" said it failed when only the chat couldn't move. Long names and lines ran over two rows instead of being cut short, because of one style rule.

## Phase 46: fair points, and an AI that knows what day it is

- **Covering counts when a chat was passed to you.** Answering a colleague's customer unasked used to pay five times more than answering your own. It still counts, as an ordinary answer. Picking up a chat that someone missed counts as before.
- **Stopping the clock buys nothing.** Pressing "No reply needed" and taking it back later could turn a late answer into one in time. Whoever stopped the clock is now judged by the original promise to the customer.
- **The AI knows the day, the time and whether the team is in.** "A room for tomorrow?" is looked up for the right date.
- **Hand-over messages in the customer's language.** With a Claude key, the AI translates your own hand-over and "we're closed" messages, and adds nothing. If a link, number placeholder or message goes missing in translation, the original goes out. Off-limits answers are always sent word for word.
- **Deal search finds everyone on a deal**, so a payment from a parent leads to the student's deal.
- **For agencies:** a client's own sign-in address is shown next to yours, and copying a client's setup replaces the old name in buttons, groups, stages and rules too.
- **Backups can leave the server.** Set `BACKUP_TO` and each backup is also copied to another disk or machine. A failed copy raises an alarm.
- **Fixed:** the record of a deleted customer lost the newest months when there were many payments. An admin correcting an old sale removed the credit of someone who had left. Backups from much older versions couldn't be restored.

## Phase 47: chats that don't stay for ever

- **Delete old chats automatically**, per client, in Settings, Access. Off unless an admin chooses 3 to 36 months and types DELETE after seeing how many messages it affects.
- What was said, private notes, photos and files go for good. The rows stay without their content, so reply times, reports and broadcast figures don't change. Contacts, deals and payments stay.
- Works in the background in small steps. Clearing 600,000 old messages out of 1.2 million takes about two hours.
- A restore never brings an old limit back. It keeps the one in use now, or none, and says so.
- Backups keep the content until they expire (14 days by default, and copies elsewhere until you delete them).

## Phase 48: tell them how to pay

- **How to pay**, in Settings, Bookings: a UPI ID, bank details or a payment link. **Ask for payment** includes it, and the person sees the exact message before sending.
- Outside WhatsApp's 24 hours it goes into a template with a fifth value, which the recommended template now has.
- Only admins can change it. Every change is in the activity record, and copying a client's setup never copies it.
- Marking the money as received is still done by a person. Doing that automatically needs the business's payment provider account.

## Phase 49: the pipeline as a table, by date, to take along

Asked for by the owner of the product.

- **Table.** The same deals as rows, with stage, value, owner, who won it, money received and dates. Sorted by any column, 50 to a page, with totals for everything that matches.
- **Dates.** Today, this or last week, month, quarter and year, or chosen dates. On the board, in the table and in Needs a next step. Someone chooses whether that means added, won or lost, or the follow-up. Days are counted in the business's time zone.
- **Export.** A CSV file with exactly what the table shows, on all pages and in the same order. Admins only, and recorded.
- **Speed.** With 30,000 deals a page opens in 0.1 to 0.4 seconds, and exporting all of them takes 0.6.

## Phase 50: reset anyone's password

Asked for by the owner of the product. Clients → People lists everyone who can sign in, in every client, with search. An agency admin presses **Reset password** and sends the person a link that works once, for an hour, so nobody else ever knows the new password. For a lost phone or a leaked password, the old one can be stopped at once. Every reset is in the client's activity record.

## Phase 51: choose your AI

Asked for by the owner of the product.

- **Provider and key.** Claude, OpenAI, Google Gemini, Google Vertex AI or OpenRouter, per brand, with the brand's own key. One key is kept at a time and only ever goes to the provider it was entered for.
- **A short list of models.** Each takes look-ups and fixed-format answers, and scores at least 30 on the Artificial Analysis Intelligence Index. There was no recent tool-use benchmark covering all of them, so a general score stands in for it, and every choice is tested for real before it is saved.
- **Clear about the weaker ones.** Models under 50 are marked Less accurate, shown beside the best one from the same provider, and need a tick to confirm. The mark stays on AI replies while one is in use.
- **Not tested with real keys.** Each provider's format was checked against stand-ins built from its documentation.

## Phase 52: company and brands

What used to be called the agency and its clients is now the company and its brands, in the app, its addresses and these guides. Old `/agency` links still work. Earlier phases on this page keep the old words.

## How phases 8 onwards were chosen

After each round of building, a panel of buyers walked through their working day with the product, argued, and agreed what came next.
**These panels were role-played by AI, not real customers.** They are good at finding gaps in the product. They are not evidence that anyone will pay. Before relying on this order, show the product to five real businesses and watch them use it.

| Panel | Who | Main outcome |
|---|---|---|
| 1 | Online fashion shop, property brokerage, clinic chain, reselling agency | Access rules, phone alerts, client health (8–10) |
| 2 | The same kinds of buyer, debating in pairs | Sources, bookings, off-limits topics, shared screens, send later (11–13) |
| 3 | Online fashion shop, 12-person property broker, dental group, agency with 15 clients | "The customer and the team must never believe different things" (14–15) |
| 4 | Coaching institute, car service dealer, field-sales manager, shop owner with 5 staff | First hour after connecting, coaching without scores, nothing lost when someone leaves (16–17) |
| 5 | Restaurant with 6 outlets, support head with 25 agents, travel agency, IT administrator | Backups that restore, shift handover, reasons and payments (18–19) |
| 6 | Security consultant, first-day sales rep, owner wary of AI, accessibility specialist | Password links, security fixes, checking the AI, screen readers (20) |
| 7 | Campaign manager, support lead, data-protection officer, owner on a phone | Broadcasts that stop themselves, STOP that holds, export and delete for one customer, bulk actions, weekly summary (21–22) |
| 8 | Front desk of a three-branch clinic, finance head of a distributor, integration developer, new hire on a phone | Safe API, webhooks that recover, wrong-branch handover, cover for follow-ups (23) |
| 9 | Owner switching CRM mid-season, sceptical accountant, field rep on weak signal, manager who suspects gaming | Figures that hold up, moving in, recovery from lost connections (24) |
| 10 | Agency going live tomorrow, hospital IT reviewer, screen-reader user, person on call at 2 a.m. | Proof of a working connection, recovery, an outside alarm (25); stronger sign-in, large text (26) |
| 11 | Tutoring-centre owner on a phone, head of sales, finance person, engineer doing due diligence | Follow-ups from the chat, month end, quiet deals, targets, safer restore (27) |
| 12 | Furniture shop in the festive rush, support lead who relies on automation, new employee in the inbox all day, agency with 20 clients | Right person and answer, once (28); broadcasts that wait, shortcuts, copied setup (29) |
| 13 | Diagnostic lab chain, travel agency, car workshop, sceptical head of operations | Ten defects, exact promises, customer time zones, payment plans (30) |
| 14 | Insurance broker, wedding company, exam-coaching institute, sceptical head of operations | Ten defects, voice notes, renewals that open themselves (31); several people on a deal, asking for payment (32) |
| 15 | Property developer with three sites, clinic front desk, exporter, support operations lead with shifts | Ten defects, shared mornings, weekly hours (33), shared-screen queue, closing well (34) |
| 16 | Diagnostics-kit distributor, coaching institute, agency with 15 clients, home-services firm with technicians | Ten defects, changing who goes on a visit, quick reply files (35); joining records, templates with files (36) |
| 17 | Used-car dealer, skincare shop, dental chain on shared screens, industrial supplier who only uses a phone | Eight defects, the closing window, files kept with templates, joining from the chat (37) |
| 18 | Physiotherapy clinic, appliance service with 25 technicians, coaching institute, agency with 15 clients | Seven defects, day and person in Bookings, On the way, what uses a template (38) |
| – | No panel. An accessibility check and a security review of our own code | Works for everyone (39), nobody keeps a way in (40) |
| 19 | School admissions, pharmacy chain, 24-hour freight broker, wedding caterer | Ten defects, most in how covering is timed and scored. A fair turn (41) |
| 20 | Furniture showroom in its first week, 40-person solar installer, online brand with AI and its own tools, agency with 20 clients | Ten defects and a code review with six more. The bill and the night (42) |
| 21 | Field agent with only a phone, coaching team lead, cosmetics marketing manager, developer connecting an ERP | Eight defects. Good on a phone, good for a group lead (43) |
| 22 | Admissions office in its peak week, evening supervisor at a repair company, owner with five minutes a day, new hire on an old phone | Six defects. Less in the way (44) |
| 23 | Jewellery shop with three branches, loan adviser with strict privacy, distributor with 12 reps and an accountant, operations lead on their own server | Nine defects, the worst in restoring. A restore you can trust (45) |
| 24 | Agency with 15 small clients, coaching institute with six reps, homestay group with guests at night, rep trying to beat the leaderboard | Five defects. Fair points, and an AI that knows what day it is (46) |
| 25 | Compliance officer of a clinic group, founder about to pay | No off-server backups (done in 46). No automatic deletion of old chats (47) |
| 26 | Travel agency owner, agency with 30 clients | Paying a deposit from the chat (how to pay is included since 48, automatic confirmation is open), and clients connecting their own number through Meta's sign-up. The open parts need a payment or Meta partner account (open, see Later) |

They also turned things down: commissions, a full calendar, a product catalogue, a visual flow builder, multi-touch attribution, a phone dialler, and more leaderboard features. Each would add weight without getting a customer answered sooner.

## What breaks as a business grows, and what handles it

| Problem | What the product does |
|---|---|
| Customers belong to a person, not the business | Chats and numbers stay with the business. Leaving takes one step, with a new owner for everything |
| "I thought you were replying" | One handler at a time, always shown |
| Busy hours hide late replies | Most urgent first, automatic cover, and misses that can't be hidden |
| Arguments over who made the sale | Credit is recorded when the deal is won, and changes are logged |
| Staff take the customer list | Hidden numbers, limited views, exports recorded |
| The owner becomes the bottleneck | Group leads, overflow groups, and alerts only when everyone has missed |
| Chats grow to hundreds of thousands | Load tested with 60,000 chats and 1.2 million messages on one machine |

## Measures

Share of waits answered within target; median reply time; waits nobody met; share answered by a colleague.

## What this can't do

- If Meta itself is down, nothing can be sent. Messages are kept and go out, or are flagged, afterwards.
- WhatsApp's 24-hour window belongs to each number. A backup number can only open with an approved template, and the customer sees a different number.
- If Meta blocks the whole business account, every number under it stops. A second business account is the only protection.
- Nobody can be reached who isn't signed in or connected to alerts. Escalation webhooks can ring a phone through n8n.

## Later

Biggest gaps heard last (simulated buyers): **payment links** that mark a deposit as received, which need the business's payment provider account, and **Meta's embedded sign-up**, which needs Meta's partner review.

Hindi interface · skills and language routing · weekly shift rotas · customer satisfaction scores · numbers from several Meta business accounts in one workspace · OAuth for tool servers.
