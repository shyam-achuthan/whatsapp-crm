import { startClock } from "./clock";
import { conversationFor, pickNumber } from "./contacts";
import { sql, type Db } from "./db";
import { alertUsers, notify } from "./events";
import { handoff } from "./handoff";
import { queueMessage, UserError } from "./outbound";
import { emit } from "./outgoing-webhooks";
import { alertAdmins, ensureHandler } from "./routing";
import type { Contact, Conversation, Template, Workspace } from "./types";
import { fillVars, windowOpen } from "./util";
import { place, sameTime, zoneFor } from "./zones";

export type Status = "waiting" | "confirmed" | "change" | "cancelled" | "done" | "no_show";
export type Choice = "yes" | "change" | "no";
export interface Booking {
  id: string; workspace_id: string; contact_id: string; conversation_id: string | null; kind: "visit" | "order"; title: string; detail: string; ref: string | null; value: string | null; at: Date | null; user_id: string | null;
  status: Status; ask_at: Date | null; asked_at: Date | null; remind_at: Date | null; reminded_at: Date | null; ask_message_id: string | null; call_from: Date | null; calls: number; stop: boolean; tell: boolean; problem: string | null; created_at: Date;
}
export const ASK_BUTTONS = ["Confirm", "Change", "Cancel"];
export const ASK_TEXT = {
  visit: "Hi {{1}}, a reminder about your {{2}} on {{3}}. Will you be able to come?",
  order: "Hi {{1}}, thank you for your order {{2}} for {{3}}. Shall we send it?",
};
const H = 3600_000, STEP = 15 * 60_000, CHOICES: Choice[] = ["yes", "change", "no"];

const hour = (tz: string, d: Date) => Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(d));
const night = (tz: string, d: Date) => { const h = hour(tz, d); return h < 9 || h >= 20; };
/** Nobody is messaged before 9:00 or after 20:00. Visits are asked earlier, orders wait for the morning. */
export function daytime(tz: string, d: Date, way: 1 | -1): Date {
  if (!night(tz, d)) return d;
  let t = Math.floor(+d / STEP) * STEP;
  do t += way * STEP; while (night(tz, new Date(t)));
  return new Date(t);
}
/** When to ask, and when to send the short reminder. A visit booked for the next day or so is asked straight away. */
export function plan(tz: string, kind: Booking["kind"], at: Date | null, now = new Date()) {
  if (kind === "order" || !at) return { ask: daytime(tz, now, 1), remind: null, close: true };
  const day = daytime(tz, new Date(+at - 24 * H), -1), soon = new Date(+at - 2 * H);
  const close = +day - +now < 2 * H;
  // An early visit gets no reminder at dawn. A late one is reminded before 20:00.
  const remind = hour(tz, soon) >= 20 ? daytime(tz, soon, -1) : soon;
  return { close, ask: close ? daytime(tz, now, 1) : day, remind: +remind - +now > H && hour(tz, remind) >= 7 ? remind : null };
}
export const when = (tz: string, at: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(at);
export const flat = (s: string) => s.replace(/\s+/g, " ").trim() || "-"; // Meta rejects line breaks inside template values.
const amount = (ws: Workspace, v: string) => new Intl.NumberFormat(ws.currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency: ws.currency, maximumFractionDigits: Number(v) % 1 ? 2 : 0 }).format(Number(v));
/** Visits happen on the business's clock. A customer elsewhere is told whose time it is, so nobody comes at the wrong hour. */
const spot = (ws: Workspace, zone: string, at: Date) => `${when(ws.timezone, at)}${sameTime(ws.timezone, zone, at) ? "" : ` (${place(ws.timezone)} time)`}`;
const third = (ws: Workspace, b: Booking, zone: string) => flat(b.kind === "visit" ? `${spot(ws, zone, b.at!)}${b.detail ? `, ${b.detail}` : ""}` : b.value !== null ? amount(ws, b.value) : b.detail);

const log = (db: Db, b: Booking, conv: string | null, kind: string, by?: string | null, extra = "") =>
  conv ? db`insert into conversation_events (workspace_id, conversation_id, kind, by_user, note) values (${b.workspace_id}, ${conv}, ${`booking_${kind}`}, ${by ?? null}, ${`${b.title}${extra}`.slice(0, 500)})` : null;
async function changed(db: Db, b: Booking) {
  const [c] = await db`select name, wa_id from contacts where id = ${b.contact_id}`;
  await emit(db, b.workspace_id, "booking.updated", { booking_id: b.id, kind: b.kind, ref: b.ref, title: b.title, status: b.status, at: b.at, value: b.value === null ? null : Number(b.value), contact_id: b.contact_id, name: c.name, phone: c.wa_id });
  await notify(db, b.workspace_id, b.conversation_id ?? undefined);
}

/** Sends the question with its buttons. What can't be sent goes on the call list with the reason, never silently missing. */
export async function ask(db: Db, ws: Workspace, b: Booking, o: { by?: string; reminder?: boolean; aside?: boolean } = {}) {
  const [c] = await db<Contact[]>`select * from contacts where id = ${b.contact_id}`;
  const [old] = b.conversation_id ? await db<Conversation[]>`select * from conversations where id = ${b.conversation_id}` : [];
  const v = old ?? (await conversationFor(db, ws.id, b.contact_id, await pickNumber(db, ws.id, b.contact_id), "closed"));
  const vars = [flat(c.name.split(" ")[0] || "there"), flat(b.title), third(ws, b, await zoneFor(db, b.contact_id))], ids = CHOICES.map((x) => `bk:${b.id}:${x}${b.at ? `:${+b.at}` : ""}`);
  const base = { workspaceId: ws.id, conversationId: v.id, ...(o.by ? { sender: "agent" as const, authorId: o.by, aside: o.aside } : { sender: "bot" as const }) };
  let id: string | null = null, problem: string | null = null;
  if (windowOpen(v.last_inbound_at)) id = await queueMessage(db, base, { kind: "interactive", body: fillVars(ASK_TEXT[b.kind], vars), buttons: ASK_BUTTONS, ids });
  else {
    const [t] = await db<Template[]>`select * from templates where id = ${b.kind === "visit" ? ws.visit_template_id : ws.order_template_id} and status = 'APPROVED' and supported`;
    if (c.opt_in === "opted_out") problem = "They opted out of messages";
    else if (!t) problem = "No approved template is chosen in Settings, Bookings";
    else if (t.variable_count > 3) problem = "The chosen template has more than three values";
    else id = await queueMessage(db, base, { kind: "template", template: t, variables: vars.slice(0, t.variable_count), ...(t.buttons.length === 3 && { ids }) });
  }
  const [n] = await db<Booking[]>`update bookings set conversation_id = ${v.id}, problem = ${problem}, ask_message_id = coalesce(${id}, ask_message_id), ${o.reminder ? db`reminded_at = now()` : db`asked_at = now(), call_from = now() + ${problem ? 0 : 3}::int * interval '1 hour'`} where id = ${b.id} returning *`;
  await notify(db, ws.id, v.id);
  return n;
}

interface New { contactId: string; conversationId?: string | null; kind: Booking["kind"]; title: string; detail?: string; at?: Date | null; value?: number | null; ref?: string | null; userId?: string | null; by?: string; tell?: boolean }
export async function book(db: Db, ws: Workspace, o: New): Promise<{ booking: Booking; created: boolean; clash: string | null }> {
  if (o.kind === "visit" && (!o.at || Number.isNaN(+o.at) || +o.at < Date.now())) throw new UserError("Choose a date and time in the future.");
  if (!o.title.trim()) throw new UserError("Say what is being booked or ordered.");
  const at = o.kind === "visit" ? o.at! : null, zone = await zoneFor(db, o.contactId), p = plan(zone, o.kind, at);
  const [b] = await db<Booking[]>`insert into bookings (workspace_id, contact_id, conversation_id, kind, title, detail, ref, value, at, user_id, ask_at, remind_at, created_by)
    values (${ws.id}, ${o.contactId}, ${o.conversationId ?? null}, ${o.kind}, ${flat(o.title).slice(0, 120)}, ${flat(o.detail || "").replace(/^-$/, "").slice(0, 200)}, ${o.ref || null}, ${o.value ?? null}, ${at}, ${o.userId ?? null}, ${p.ask}, ${p.remind}, ${o.by ?? null})
    on conflict (workspace_id, kind, ref) where ref is not null do nothing returning *`;
  if (!b) { const [x] = await db<Booking[]>`select * from bookings where workspace_id = ${ws.id} and kind = ${o.kind} and ref = ${o.ref!}`; return { booking: x, created: false, clash: null }; }
  await log(db, b, b.conversation_id, "made", o.by, at ? `, ${when(ws.timezone, at)}` : "");
  let booking = b;
  if (o.tell && o.conversationId && o.by) {
    // Close to the visit the first message already asks for a yes. Further away it only gives the details, and the question comes the day before.
    // Someone chatting with us now can be asked at any hour. Quiet hours are for messages we start.
    if (p.close) booking = await ask(db, ws, b, { by: o.by });
    else await queueMessage(db, { workspaceId: ws.id, conversationId: o.conversationId, sender: "agent", authorId: o.by }, { kind: "text", body: `You're booked: ${b.title}, ${third(ws, b, zone)}. We'll check with you the day before. Tell us here if anything changes.` });
  }
  await changed(db, booking);
  await tellStaff(db, ws, b, o.by, "New visit for you");
  return { booking, created: true, clash: await clashes(db, ws, booking) };
}
/** Whoever goes to the customer hears about it, unless they did it themselves. No link, because they may not be allowed to open the chat. */
export const tellStaff = async (db: Db, ws: Workspace, b: Booking, by: string | undefined, what: string) => { if (b.kind === "visit" && b.user_id && b.user_id !== by) await alertUsers(db, ws.id, undefined, [b.user_id], `${what}: ${b.title}${b.at ? `, ${when(ws.timezone, b.at)}` : ""}`); };
/** Someone else goes. The customer isn't asked again, because their time stays the same. */
export async function giveVisit(db: Db, ws: Workspace, id: string, to: string | null, by: string) {
  const [old] = await db<Booking[]>`select * from bookings where id = ${id} and workspace_id = ${ws.id} and kind = 'visit' for update`;
  if (!old) throw new UserError("That booking no longer exists.");
  if (old.user_id === to) return null;
  const [u] = to ? await db`select u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} and m.user_id = ${to}` : [];
  if (to && !u) throw new UserError("Choose someone from your team.");
  const b = { ...old, user_id: to };
  await db`update bookings set user_id = ${to} where id = ${id}`;
  await log(db, b, b.conversation_id, "given", by, u ? `, ${u.name}` : "");
  await tellStaff(db, ws, old, by, "No longer yours");
  await tellStaff(db, ws, b, by, "New visit for you");
  await changed(db, b);
  return clashes(db, ws, b);
}
async function clashes(db: Db, ws: Workspace, b: Booking) {
  if (!b.user_id || !b.at) return null;
  const [off] = await db`select u.name from absences a join users u on u.id = a.user_id where a.workspace_id = ${ws.id} and a.user_id = ${b.user_id} and ${b.at} between a.starts_at and a.ends_at limit 1`;
  if (off) return `${off.name} is on leave then`;
  const [x] = await db`select b.at, u.name from bookings b join users u on u.id = b.user_id where b.workspace_id = ${ws.id} and b.user_id = ${b.user_id} and b.id <> ${b.id} and b.kind = 'visit' and b.status in ('waiting','confirmed','change') and b.at > ${new Date(+b.at - H)} and b.at < ${new Date(+b.at + H)} limit 1`;
  return x ? `${x.name} also has a visit at ${new Intl.DateTimeFormat("en-GB", { timeZone: ws.timezone, hour: "numeric", minute: "2-digit", hour12: true }).format(x.at)}` : null;
}
/** Someone is leaving for the customer. It isn't an answer, so a question they asked keeps its clock. */
export async function onWay(db: Db, ws: Workspace, id: string, by: string) {
  const [b] = await db<Booking[]>`update bookings set on_way_at = now() where id = ${id} and workspace_id = ${ws.id} and kind = 'visit' and on_way_at is null and status in ('waiting','confirmed') returning *`;
  if (!b) throw new UserError("They've already been told, or the visit has changed.");
  const [v] = b.conversation_id ? await db<Conversation[]>`select * from conversations where id = ${b.conversation_id}` : [], [u] = b.user_id ? await db`select split_part(name, ' ', 1) as name from users where id = ${b.user_id}` : [];
  if (!v || !windowOpen(v.last_inbound_at)) throw new UserError("They haven't written in the last 24 hours, so WhatsApp doesn't allow this message. Please call them.");
  await queueMessage(db, { workspaceId: ws.id, conversationId: v.id, sender: "agent", authorId: by, aside: true }, { kind: "text", body: `${u ? `${u.name} is` : "We're"} on the way to you now for your ${b.title}.` });
}
/** A new time cancels every reminder for the old one and asks again. tell = let the customer know now, or first thing in the morning at night. */
export async function reschedule(db: Db, ws: Workspace, id: string, at: Date, by?: string, tell = false, here = false): Promise<{ clash: string | null; told: "now" | "later" | "call" | null }> {
  if (Number.isNaN(+at) || +at < Date.now()) throw new UserError("Choose a date and time in the future.");
  const [who] = await db`select contact_id, status from bookings where id = ${id} and workspace_id = ${ws.id} and kind = 'visit'`;
  if (!who) throw new UserError("That booking no longer exists.");
  const zone = await zoneFor(db, who.contact_id), p = plan(zone, "visit", at);
  const [b] = await db<Booking[]>`update bookings set at = ${at}, status = 'waiting', ask_at = ${p.ask}, asked_at = null, remind_at = ${p.remind}, reminded_at = null, ask_message_id = null, call_from = null, calls = 0, problem = null, tell = false, stop = false, on_way_at = null where id = ${id} and workspace_id = ${ws.id} and kind = 'visit' returning *`;
  if (!b) throw new UserError("That booking no longer exists.");
  await log(db, b, b.conversation_id, "moved", by, `, ${when(ws.timezone, at)}`);
  await changed(db, b);
  await tellStaff(db, ws, b, by, "Moved");
  let told: "now" | "later" | "call" | null = null;
  // From the bookings list it isn't an answer to whatever they asked in the chat, unless they asked for this change.
  const aside = !here && who.status !== "change";
  if (tell) {
    const now = new Date(), next = daytime(zone, now, 1), [v] = b.conversation_id ? await db<Conversation[]>`select * from conversations where id = ${b.conversation_id}` : [];
    if (+next > +now) {
      // It's night, so the question itself carries the new time in the morning. If that's too late, someone has to call.
      told = +next < +at ? "later" : "call";
      await db`update bookings set ${told === "later" ? db`ask_at = ${next}` : db`asked_at = now(), call_from = now(), problem = 'Too late to message them about the new time'`} where id = ${b.id}`;
    } else if (!p.close && v && windowOpen(v.last_inbound_at)) {
      await queueMessage(db, { workspaceId: ws.id, conversationId: v.id, ...(by ? { sender: "agent" as const, authorId: by, aside } : { sender: "bot" as const }) }, { kind: "text", body: `Your ${b.title} has moved to ${third(ws, b, zone)}. We'll check with you the day before. Tell us here if that doesn't suit you.` });
      told = "now";
    } else told = (await ask(db, ws, b, { by, aside })).problem ? "call" : "now";
  }
  return { clash: await clashes(db, ws, b), told };
}
export async function setStatus(db: Db, ws: Workspace, id: string, status: Status, by?: string) {
  const [b] = await db<Booking[]>`update bookings set status = ${status}, stop = false, tell = false, problem = null, call_from = ${status === "change" ? db`now()` : null} where id = ${id} and workspace_id = ${ws.id} returning *`;
  if (!b) throw new UserError("That booking no longer exists.");
  await log(db, b, b.conversation_id, status, by);
  await changed(db, b);
  return b;
}

/** Our side calls it off. The customer hears now if WhatsApp allows it, otherwise someone has to call. */
export async function callOff(db: Db, ws: Workspace, id: string, by: string, tell: boolean, here = false): Promise<"told" | "call" | null> {
  const [was] = await db`select status from bookings where id = ${id} and workspace_id = ${ws.id} for update`;
  if (was && ["cancelled", "done"].includes(was.status)) throw new UserError(was.status === "cancelled" ? "This is already cancelled." : "This is already finished.");
  const b = await setStatus(db, ws, id, "cancelled", by);
  await tellStaff(db, ws, b, by, "Cancelled");
  if (!tell) return null;
  const [v] = b.conversation_id ? await db<Conversation[]>`select * from conversations where id = ${b.conversation_id}` : [], now = new Date(), zone = await zoneFor(db, b.contact_id);
  if (!v || !windowOpen(v.last_inbound_at) || +daytime(zone, now, 1) > +now) { const day = daytime(zone, now, 1); await db`update bookings set tell = true, calls = 0, call_from = ${+day > +now ? day : db`now()`} where id = ${b.id}`; return "call"; }
  await queueMessage(db, { workspaceId: ws.id, conversationId: v.id, sender: "agent", authorId: by, aside: !here && was?.status !== "change" }, { kind: "text", body: b.at ? `We're sorry, we have to cancel your ${b.title} on ${spot(ws, zone, b.at)}. Message us here to choose another time.` : `We've cancelled your order: ${b.title}. Message us here if you have a question.` });
  return "told";
}
const YES = new Set(["yes", "y", "ok", "okay", "confirm", "confirmed", "yes confirm", "yes confirmed", "haan", "han", "ha", "haa", "ji", "haan ji", "ji haan", "हाँ", "हां", "जी", "👍"]);
const NO = new Set(["cancel", "cancel it", "please cancel", "cancel karo", "cancel kar do"]), UNSURE = new Set(["no", "nahi", "nahin", "नहीं", "change", "reschedule"]);
/** Reads a typed reply only when our question is the last thing we sent, so "ok" elsewhere in a chat never confirms anything. */
async function typed(db: Db, convId: string, body: string): Promise<{ id: string; choice: Choice; at?: string } | null> {
  const w = body.trim().toLowerCase().replace(/[.!,\s]+$/, ""), choice = YES.has(w) ? "yes" : NO.has(w) ? "no" : UNSURE.has(w) ? "change" : null;
  if (!choice) return null;
  const [b] = await db`select b.id from (select id from messages where conversation_id = ${convId} and direction = 'out' order by seq desc limit 1) m join bookings b on b.ask_message_id = m.id where b.status in ('waiting','confirmed')`;
  return b ? { id: b.id, choice } : null;
}
/** Handles a tap or a typed yes. "settled" means nobody has to do anything more. */
export async function answerBooking(db: Db, ws: Workspace, conv: Conversation, contact: Contact, button: string | undefined, body: string): Promise<false | "settled" | "person"> {
  const tap = button?.match(/^bk:([0-9a-f-]{36}):(yes|change|no)(?::(\d+))?$/), a = tap ? { id: tap[1], choice: tap[2] as Choice, at: tap[3] } : await typed(db, conv.id, body);
  if (!a) return false;
  const [b] = await db<Booking[]>`select * from bookings where id = ${a.id} and workspace_id = ${ws.id} and contact_id = ${contact.id} for update`;
  if (!b || ["done", "no_show"].includes(b.status) || (b.at && +b.at < Date.now())) return false;
  const choice = b.status === "cancelled" && a.choice === "yes" ? "change" : a.choice; // Changed their mind after cancelling: a person decides.
  const say = (text: string) => queueMessage(db, { workspaceId: ws.id, conversationId: conv.id, sender: "bot" }, { kind: "text", body: text });
  const tell = (text: string) => { const who = b.user_id ?? conv.owner_id; return who ? alertUsers(db, ws.id, conv.id, [who], text) : alertAdmins(db, ws.id, text, conv.id); };
  await db`update bookings set conversation_id = ${conv.id} where id = ${b.id}`;
  // The buttons of an old message stay on the customer's phone. A yes or no to a time that has changed isn't an answer about the new one.
  if (a.at && b.at && Number(a.at) !== +b.at && a.choice !== "change" && ["waiting", "confirmed"].includes(b.status)) { await db`update bookings set status = 'waiting' where id = ${b.id}`; await ask(db, ws, { ...b, conversation_id: conv.id }); return "settled"; }
  if (choice === "yes") {
    if (b.status !== "confirmed") await setStatus(db, ws, b.id, "confirmed");
    await say(b.kind === "visit" ? `Confirmed. See you ${spot(ws, await zoneFor(db, b.contact_id), b.at!)}.` : "Confirmed. We'll get your order ready.");
    return "settled";
  }
  if (choice === "no") {
    const news = b.status !== "cancelled";
    if (news) await setStatus(db, ws, b.id, "cancelled");
    // Nothing here can stop a parcel. A person does that in the shop, so it stays on their list until they say it's done.
    if (news && b.kind === "order") await db`update bookings set stop = true, call_from = now() where id = ${b.id}`;
    await say(b.kind === "visit" ? "Your booking is cancelled. Message us here any time to choose another." : "Thanks for telling us. We'll stop this order. If it has already left, we'll message you here.");
    if (news) await tell(`${contact.name || "A customer"} cancelled: ${b.title}`);
    return "settled";
  }
  await setStatus(db, ws, b.id, "change");
  if (conv.needs_human) { await startClock(db, ws, conv.id); await ensureHandler(db, conv.id); } else await handoff(db, ws, conv, contact, `Wants to change: ${b.title}`);
  return "person";
}

/** Sends every question and reminder that is due. Each is its own transaction, so one bad booking can't hold up the rest. */
export async function sweepBookings() {
  for (const reminder of [false, true]) {
    const due = await sql`select b.id from bookings b join workspaces w on w.id = b.workspace_id where w.active and (b.at is null or b.at > now()) and ${reminder ? sql`b.status = 'confirmed' and b.reminded_at is null and b.remind_at <= now()` : sql`b.status = 'waiting' and b.asked_at is null and b.ask_at <= now()`} order by coalesce(b.at, b.created_at) limit 100`;
    for (const d of due) {
      try {
        await sql.begin(async (tx) => {
          const [b] = await tx<Booking[]>`select * from bookings where id = ${d.id} and ${reminder ? tx`status = 'confirmed' and reminded_at is null` : tx`status = 'waiting' and asked_at is null`} for update skip locked`;
          if (!b) return;
          const [ws] = await tx<Workspace[]>`select * from workspaces where id = ${b.workspace_id}`;
          await ask(tx, ws, b, { reminder });
        });
      } catch (e) {
        console.error("[bookings]", d.id, (e as Error).message);
        await sql`update bookings set problem = 'The message could not be sent', call_from = now(), ${reminder ? sql`reminded_at` : sql`asked_at`} = now() where id = ${d.id}`;
      }
    }
  }
}
/** Who needs a phone call or a decision. Expects bookings as b and the question's message as m. */
export const needsCall = (db: Db) => db`(b.stop or b.tell or b.status = 'change' or (b.status = 'waiting' and b.asked_at is not null and (b.at is null or b.at > now())) or (b.kind = 'visit' and b.status in ('waiting','confirmed') and b.at < now() - interval '30 minutes' and b.at > now() - interval '30 days'))
  and ((m.status = 'failed' and b.calls = 0) or coalesce(b.call_from, b.at, b.created_at) <= now())`;
