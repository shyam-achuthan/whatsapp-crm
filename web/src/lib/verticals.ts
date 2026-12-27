import { sql, type Db, type Json } from "./db";
import { addReady } from "./guards";
import type { Action, Trigger } from "./types";

interface Kit {
  label: string; stages: [string, "open" | "won" | "lost"][]; instructions: string; faqs: [string, string][];
  rules: { name: string; trigger: Trigger; keywords?: string[]; delay?: number; actions: Action[] }[]; replies: [string, string][]; guard?: string;
}
const away: Kit["rules"][number] = { name: "Away message", trigger: "outside_hours", actions: [{ type: "send_text", text: "Hi {first_name}, thanks for writing! We are closed right now and will reply when we open." }] };
const follow = (text: string): Kit["rules"][number] => ({ name: "Follow up when they go quiet", trigger: "no_reply", delay: 4, actions: [{ type: "send_text", text }] });

/** Starter content. Answers in [brackets] are placeholders the brand must replace, and the AI page flags them. */
export const KITS: Record<string, Kit> = {
  general: {
    label: "General business", stages: [["New", "open"], ["Talking", "open"], ["Won", "won"], ["Lost", "lost"]],
    instructions: "", faqs: [["What are your opening hours?", "[Add your opening hours]"], ["Where are you located?", "[Add your address]"]],
    rules: [away, follow("Hi {first_name}, just checking in. Do you have any other questions?")], replies: [["thanks", "Thank you! Is there anything else I can help with?"]],
  },
  clinic: {
    label: "Clinic", guard: "medical", stages: [["New enquiry", "open"], ["Appointment booked", "open"], ["Visited", "won"], ["Did not book", "lost"]],
    instructions: "Never give medical advice, a diagnosis or medicine names. For any symptom question, hand off to the clinic team. For appointments, collect the patient's name, preferred day and time, then hand off to confirm.",
    faqs: [["What are the clinic timings?", "[Add timings]"], ["What is the consultation fee?", "[Add fee]"], ["How do I book an appointment?", "Please share the patient's name and your preferred day and time, and our team will confirm the slot."], ["Where is the clinic?", "[Add address and map link]"]],
    rules: [
      { name: "Welcome menu", trigger: "first_message", actions: [{ type: "send_buttons", text: "Hi {first_name}, welcome! How can we help you today?", buttons: ["Book appointment", "Timings", "Talk to us"] }] },
      { name: "Talk to us", trigger: "keyword", keywords: ["talk to us", "emergency", "urgent"], actions: [{ type: "add_tag", tag: "priority" }, { type: "handoff" }] },
      away, follow("Hi {first_name}, would you still like to book an appointment? Share a day and time that suits you."),
    ],
    replies: [["confirm", "Your appointment is confirmed. Please arrive 10 minutes early."], ["reports", "Please bring any earlier reports and prescriptions with you."]],
  },
  real_estate: {
    label: "Real estate", guard: "promises", stages: [["New lead", "open"], ["Qualified", "open"], ["Site visit", "open"], ["Negotiation", "open"], ["Booked", "won"], ["Lost", "lost"]],
    instructions: "Help buyers and tenants by finding out budget, preferred area, number of bedrooms and move-in timeline, one question at a time. Once you have these, hand off so an agent can share matching properties. Never promise prices, returns or availability.",
    faqs: [["Which areas do you cover?", "[Add areas]"], ["Do you charge brokerage?", "[Add brokerage terms]"], ["How do I schedule a site visit?", "Tell us the property and a day that works, and an agent will confirm the visit."]],
    rules: [
      { name: "Welcome menu", trigger: "first_message", actions: [{ type: "send_buttons", text: "Hi {first_name}, thanks for getting in touch! What are you looking for?", buttons: ["Buy", "Rent", "Talk to agent"] }] },
      { name: "Buyer", trigger: "keyword", keywords: ["buy"], actions: [{ type: "add_tag", tag: "buyer" }, { type: "send_text", text: "Great! Which area do you prefer, and what is your budget?" }] },
      { name: "Tenant", trigger: "keyword", keywords: ["rent"], actions: [{ type: "add_tag", tag: "tenant" }, { type: "send_text", text: "Sure! Which area do you prefer, and what is your monthly budget?" }] },
      { name: "Talk to agent", trigger: "keyword", keywords: ["talk to agent"], actions: [{ type: "handoff" }] },
      away, follow("Hi {first_name}, are you still looking for a property? I can arrange a site visit this week."),
    ],
    replies: [["visit", "Your site visit is confirmed. I will share the location shortly."]],
  },
  store: {
    label: "Store", guard: "promises", stages: [["New", "open"], ["Talking", "open"], ["Won", "won"], ["Lost", "lost"]],
    instructions: "Help shoppers with delivery, returns and product questions. For address changes or order problems, ask for the order number and the new details, then hand off.",
    faqs: [["Do you deliver on weekends?", "[Add delivery days]"], ["What is your return policy?", "[Add return policy]"], ["Which payment methods do you accept?", "[Add payment methods]"]],
    rules: [
      { name: "Order help", trigger: "keyword", keywords: ["refund", "damaged", "wrong item"], actions: [{ type: "add_tag", tag: "order issue" }, { type: "handoff" }] },
      away, follow("Hi {first_name}, still interested? I am happy to help you choose."),
    ],
    replies: [["shipping", "Your order has shipped. I will share the tracking link here."]],
  },
};

/** Starts a brand from another one's setup. People, contacts, numbers, answers, keys and tools stay where they are. Rules arrive switched off, because their wording was written for someone else. */
export async function copySetup(db: Db, from: string, to: string) {
  const [[a], [b]] = await Promise.all([db`select * from workspaces where id = ${from}`, db`select brand_name from workspaces where id = ${to}`]);
  // A one-word name such as "Care" can also be an everyday word, so it has to be written like the name.
  const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), old = new RegExp(`(?<![\\p{L}\\p{N}])(${esc(a.brand_name)}|${esc(a.brand_name.toUpperCase())})(?![\\p{L}\\p{N}])`, /^[\p{L}\p{N}]+$/u.test(a.brand_name) ? "gu" : "giu"), mine = (t: string) => t.replace(old, () => b.brand_name);
  await db`insert into games (workspace_id) values (${to})`;
  await db`update workspaces w set vertical = a.vertical, currency = a.currency, timezone = a.timezone, dial_code = a.dial_code, hours_start = a.hours_start, hours_end = a.hours_end, work_days = a.work_days, reasons = a.reasons, auto_create_deal = a.auto_create_deal,
    visibility = a.visibility, mask_numbers = a.mask_numbers, goes_out = a.goes_out, hidden = a.hidden, handoff_message = ${mine(a.handoff_message)} from workspaces a where a.id = ${from} and w.id = ${to}`;
  const ids = new Map<string, string>(), teams = await db`select * from teams where workspace_id = ${from} order by created_at, id`;
  for (const t of teams) { const [n] = await db`insert into teams (workspace_id, name, is_default, first_reply_mins, next_reply_mins, cover_mins, clock, prefer_online, sign_replies, ask_solved, holding_message, created_at) values (${to}, ${mine(t.name)}, ${t.is_default}, ${t.first_reply_mins}, ${t.next_reply_mins}, ${t.cover_mins}, ${t.clock}, ${t.prefer_online}, ${t.sign_replies}, ${t.ask_solved}, ${mine(t.holding_message)}, clock_timestamp()) returning id`; ids.set(t.id, n.id); }
  for (const t of teams) if (t.overflow_team_id) await db`update teams set overflow_team_id = ${ids.get(t.overflow_team_id)!} where id = ${ids.get(t.id)!}`;
  await db`insert into numbers (workspace_id, label, team_id, is_default) select ${to}, 'Main', id, true from teams where workspace_id = ${to} and is_default`;
  await db`insert into stages (workspace_id, name, position, kind) select ${to}, name, position, kind from stages where workspace_id = ${from}`;
  for (const s of await db`select id, name from stages where workspace_id = ${to}`) if (mine(s.name) !== s.name) await db`update stages set name = ${mine(s.name)} where id = ${s.id}`;
  for (const g of await db`select * from guards where workspace_id = ${from} order by created_at, id`) await db`insert into guards (workspace_id, name, phrases, reply, checks, created_at) values (${to}, ${mine(g.name)}, ${g.phrases.map(mine)}, ${mine(g.reply)}, ${g.checks}, clock_timestamp())`;
  // Templates belong to the other brand's WhatsApp account, so rules that send one can't come along.
  const rules = await db`select * from automations where workspace_id = ${from} order by created_at, id`, good = rules.filter((r) => !r.actions.some((x: { type: string }) => x.type === "send_template"));
  for (const r of good) await db`insert into automations (workspace_id, name, enabled, trigger, keywords, delay_hours, actions, created_at) values (${to}, ${mine(r.name)}, false, ${r.trigger}, ${r.keywords.map(mine)}, ${r.delay_hours}, ${sql.json(r.actions.map((x: { text?: string; buttons?: string[] }) => ({ ...x, ...(x.text && { text: mine(x.text) }), ...(x.buttons && { buttons: x.buttons.map((t) => mine(t).slice(0, 20)) }) })))}, clock_timestamp())`;
  return { rules: good.length, left: rules.length - good.length };
}
export async function applyKit(db: Db, workspaceId: string, key: string) {
  const k = KITS[key] ?? KITS.general;
  await db`insert into games (workspace_id) values (${workspaceId})`;
  await db`insert into teams (workspace_id, name, is_default) values (${workspaceId}, 'Everyone', true)`;
  await db`update workspaces set ai_instructions = ${k.instructions}, vertical = ${key} where id = ${workspaceId}`;
  await db`insert into numbers (workspace_id, label, team_id, is_default) select ${workspaceId}, 'Main', id, true from teams where workspace_id = ${workspaceId} and is_default`;
  if (k.guard) await addReady(db, workspaceId, k.guard);
  let i = 0;
  for (const [name, kind] of k.stages) await db`insert into stages (workspace_id, name, position, kind) values (${workspaceId}, ${name}, ${i++}, ${kind})`;
  for (const [question, answer] of k.faqs) await db`insert into faqs (workspace_id, question, answer) values (${workspaceId}, ${question}, ${answer})`;
  for (const [shortcut, body] of k.replies) await db`insert into quick_replies (workspace_id, shortcut, body) values (${workspaceId}, ${shortcut}, ${body})`;
  for (const r of k.rules) await db`insert into automations (workspace_id, name, trigger, keywords, delay_hours, actions, created_at)
    values (${workspaceId}, ${r.name}, ${r.trigger}, ${r.keywords ?? []}, ${r.delay ?? 4}, ${sql.json(r.actions as unknown as Json)}, clock_timestamp())`;
}
