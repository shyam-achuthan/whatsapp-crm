"use server";
import { z } from "zod";
import { openChat, record, seesContact } from "@/lib/access";
import { act, firstTime, str, uuid, type Result } from "@/lib/action";
import type { Ctx } from "@/lib/auth";
import { PAY_TEXT, PAY_TEXT_HOW } from "@/lib/collect";
import { ASK_BUTTONS, ASK_TEXT, book, callOff, giveVisit, onWay, reschedule, setStatus } from "@/lib/bookings";
import { encrypt } from "@/lib/crypto";
import { sql } from "@/lib/db";
import { notify } from "@/lib/events";
import { UserError } from "@/lib/outbound";
import { countVars, windowOpen } from "@/lib/util";
import { createTemplate } from "@/lib/whatsapp";

async function own(c: Ctx, id: string) {
  const [b] = await sql`select b.id, b.kind from bookings b join contacts c on c.id = b.contact_id where b.id = ${uuid(id)} and b.workspace_id = ${c.ws.id} and (b.user_id = ${c.user.id} or ${seesContact(c)})`;
  if (!b) throw new UserError("That booking no longer exists.");
  return b.id as string;
}
export async function makeBooking(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const v = await openChat(c, uuid(str(f, "conversation"))), kind = z.enum(["visit", "order"]).parse(str(f, "kind")), user = str(f, "user") ? uuid(str(f, "user")) : null;
    if (user && !(await sql`select 1 from memberships where workspace_id = ${c.ws.id} and user_id = ${user}`).length) throw new UserError("Choose someone from your team.");
    const raw = str(f, "value").replace(/[,\s]/g, ""), value = raw ? z.coerce.number("Enter the amount as a number.").min(0).max(1e11).parse(raw) : null;
    const r = await sql.begin(async (tx) => (await firstTime(tx, c.user.id, "booking", f)) && book(tx, c.ws, { contactId: v.contact_id, conversationId: v.id, kind, title: str(f, "title"), detail: str(f, "detail"), at: str(f, "at") ? new Date(str(f, "at")) : null, value, userId: user, by: c.user.id, tell: f.get("tell") === "on" && windowOpen(v.last_inbound_at) }));
    if (!r) return { ok: "That was already booked" };
    return { ok: r.clash ? `Booked, but check the time: ${r.clash}.` : kind === "visit" ? "Booked" : "Order added" };
  });
}
export async function moveBooking(_: Result, f: FormData) {
  return act("agent", async (c) => { const id = await own(c, str(f, "id")), r = await sql.begin(async (tx) => {
      const [b] = await tx`select at, user_id, status from bookings where id = ${id} for update`, minute = (d: Date | string) => Math.floor(+new Date(d) / 60_000);
      if (!b || ["cancelled", "done"].includes(b.status)) throw new UserError("That visit was cancelled or finished in the meantime, so nothing was changed.");
      // Only what this person changed counts. The rest may have been changed by a colleague since the form was opened, and that stays.
      const kept = f.has("was_at") && minute(str(f, "was_at")) === minute(str(f, "at")), at = kept ? (b.at as Date) : new Date(str(f, "at")), same = minute(at) === minute(b.at);
      const to = !f.has("user") || (f.has("was_user") && str(f, "was_user") === str(f, "user")) ? b.user_id : str(f, "user") ? uuid(str(f, "user")) : null;
      // Handed over first, so only the new person hears about the new time.
      const given = to !== b.user_id, clash = given ? await giveVisit(tx, c.ws, id, to, c.user.id) : null;
      return same ? { clash, told: null } : reschedule(tx, c.ws, id, at, c.user.id, f.get("tell") === "on", f.get("here") === "1");
    });
    const said = r.told === "now" ? "Moved, and the customer has been told" : r.told === "later" ? "Moved. It's night for the customer, so they're told in their morning" : r.told === "call" ? "Moved, but we can't message them. Please call" : "Saved";
    return { ok: r.clash ? `${said}. Check the time: ${r.clash}.` : said }; });
}
/** Whoever is going tells the customer, once. */
export async function onMyWay(id: string) {
  return act("agent", async (c) => { const b = await own(c, id); await sql.begin((tx) => onWay(tx, c.ws, b, c.user.id)); return { ok: "The customer has been told" }; });
}
/** Someone stopped a cancelled order in the shop. */
export async function orderStopped(id: string) {
  return act("agent", async (c) => { const b = await own(c, id); await sql`update bookings set stop = false where id = ${b}`; await notify(sql, c.ws.id); return { ok: "Taken off the list" }; });
}
/** The customer knows we called it off. */
export async function toldThem(id: string) {
  return act("agent", async (c) => { const b = await own(c, id); await sql`update bookings set tell = false where id = ${b}`; await notify(sql, c.ws.id); return { ok: "Taken off the list" }; });
}
export async function markBooking(id: string, status: string) {
  return act("agent", async (c) => { const b = await own(c, id), s = z.enum(["confirmed", "cancelled", "done", "no_show"]).parse(status); await sql.begin((tx) => setStatus(tx, c.ws, b, s, c.user.id)); return { ok: { confirmed: "Confirmed", cancelled: "Cancelled", done: "Done", no_show: "Marked as didn't come" }[s] }; });
}
export async function cancelBooking(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const id = await own(c, str(f, "id")), r = await sql.begin((tx) => callOff(tx, c.ws, id, c.user.id, f.get("tell") === "on", f.get("here") === "1"));
    return { ok: r === "told" ? "Cancelled, and the customer has been told" : r === "call" ? "Cancelled. We can't message them now, so it's on the call list" : "Cancelled" };
  });
}
export async function noAnswer(id: string) {
  return act("agent", async (c) => { const b = await own(c, id); await sql`update bookings set calls = calls + 1, call_from = now() + interval '2 hours' where id = ${b}`; await notify(sql, c.ws.id); return { ok: "Back on the list in 2 hours" }; });
}
export async function saveBookingSettings(_: Result, f: FormData) {
  return act("admin", async (c) => {
    const { ws } = c, how = str(f, "pay_details").replace(/\r/g, "").slice(0, 290);
    const pick = async (k: string, most = 3) => { const id = str(f, k); if (!id) return null; const [t] = await sql`select id, variable_count from templates where id = ${uuid(id)} and workspace_id = ${ws.id}`; if (!t) throw new UserError("Choose one of your templates."); if (t.variable_count > most) throw new UserError(most > 3 ? "Choose a payment template with up to five values: name, amount, what it's for, the date, and how to pay." : "Choose a template with up to three values: name, what it's for, and when or how much."); return t.id as string; };
    await sql`update workspaces set visit_template_id = ${await pick("visit")}, order_template_id = ${await pick("order")}, pay_template_id = ${await pick("pay", 5)}, pay_details = ${how}, goes_out = ${f.get("goes_out") === "on"} where id = ${ws.id}`;
    // Changed payment details are how fraud works, so everyone can see who did it.
    if (how !== ws.pay_details) await record(c, "pay_details", { detail: how ? `Now: ${how.replace(/\s+/g, " ")}` : "Removed" });
  });
}
export async function makeAskTemplate(kind: "visit" | "order" | "pay") {
  return act("admin", async ({ ws }) => {
    const name = { visit: "visit_reminder", order: "order_check", pay: "payment_reminder" }[z.enum(["visit", "order", "pay"]).parse(kind)], body = kind === "pay" ? (ws.pay_details ? PAY_TEXT_HOW : PAY_TEXT) : ASK_TEXT[kind], buttons = kind === "pay" ? [] : ASK_BUTTONS, cloud = ws.wa_mode === "cloud";
    if ((await sql`select 1 from templates where workspace_id = ${ws.id} and name = ${name} and language = 'en' and status <> 'DELETED'`).length) throw new UserError(`You already have a template called ${name}. Choose it from the list.`);
    if (cloud) await createTemplate(ws, { name, language: "en", category: "UTILITY", body, buttons, examples: kind === "pay" ? ["Riya", "₹5,000", "Goa trip", "2 Jan 2027", ...(ws.pay_details ? ["UPI to shop@bank"] : [])] : kind === "visit" ? ["Riya", "site visit", "Sat 2 Jan, 4:00 pm"] : ["Riya", "#1042", "₹1,499"] });
    const [t] = await sql`insert into templates (workspace_id, name, language, category, status, body, variable_count, buttons) values (${ws.id}, ${name}, 'en', 'UTILITY', ${cloud ? "PENDING" : "APPROVED"}, ${body}, ${countVars(body)}, ${buttons})
      on conflict (workspace_id, name, language) do update set status = excluded.status, body = excluded.body, buttons = excluded.buttons, variable_count = excluded.variable_count, supported = true returning id`;
    await sql`update workspaces set ${kind === "pay" ? sql`pay_template_id` : kind === "visit" ? sql`visit_template_id` : sql`order_template_id`} = ${t.id} where id = ${ws.id}`;
    return { ok: cloud ? "Sent to Meta for review. It's used as soon as it's approved." : "Template added and chosen" };
  });
}
export async function saveShopify(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const s = str(f, "secret");
    if (!s) { await sql`update workspaces set shopify_secret_enc = null where id = ${ws.id}`; return { ok: "Shopify is disconnected" }; }
    if (!/^[\w-]{16,200}$/.test(s)) throw new UserError("Copy the whole signing secret from Shopify.");
    await sql`update workspaces set shopify_secret_enc = ${encrypt(s)} where id = ${ws.id}`;
    return { ok: "Saved. Send a test order from Shopify to check it." };
  });
}
export async function saveSpend(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/).parse(str(f, "month")), source = z.string().min(1).max(80).parse(str(f, "source")), raw = str(f, "amount").replace(/[,\s]/g, "");
    if (!raw) await sql`delete from ad_spend where workspace_id = ${ws.id} and source = ${source} and month = ${month}`;
    else await sql`insert into ad_spend (workspace_id, source, month, amount) values (${ws.id}, ${source}, ${month}, ${z.coerce.number("Enter an amount.").min(0).max(1e11).parse(raw)}) on conflict (workspace_id, source, month) do update set amount = excluded.amount`;
    return { ok: "Saved" };
  });
}
