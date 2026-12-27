import { conversationFor, pickNumber } from "./contacts";
import type { PendingQuery, Row } from "postgres";
import type { Db } from "./db";
import { logDeal, type DealRow } from "./deals";
import { toCollect } from "./due";
import { queueMessage, UserError } from "./outbound";
import type { Contact, Conversation, Template, Workspace } from "./types";
import { fillVars, windowOpen } from "./util";
import { daytime } from "./bookings";
import { zoneFor } from "./zones";

export const PAY_TEXT = "Hi {{1}}, a reminder about your payment of {{2}} for {{3}}, due {{4}}. Reply here if you've already paid or have a question.";
/** With how to pay as the fifth value. WhatsApp doesn't allow a template to end with a value. */
export const PAY_TEXT_HOW = PAY_TEXT.replace(" Reply here", "\n\nHow to pay: {{5}}\n\nReply here");
export interface PayAsk { text: string; before: { at: Date; by: string | null; to: string } | null }
const flat = (s: string) => s.replace(/\s+/g, " ").trim() || "-";
const cash = (v: number, currency: string) => new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: v % 1 ? 2 : 0 }).format(v);

/** Works out the exact reminder, and sends it when a person says so. Money is never asked for automatically. */
export async function payAsk(db: Db, ws: Workspace, dealId: string, to: Contact, by: { id: string; sees: PendingQuery<Row[]> }, send: boolean, again = false): Promise<PayAsk & { sent: boolean }> {
  // One at a time, so two people pressing together can't ask the customer twice.
  const [d] = await db<(DealRow & { left: string; due: string | null })[]>`select d.*, d.balance_due_on::text as due, ${toCollect(db, db`(now() at time zone ${ws.timezone})::date`)} as left from deals d where d.id = ${dealId} for update of d`;
  if (!d?.due || Number(d.left) <= 0) throw new UserError("Nothing is due on this deal. Set a payment date first.");
  const [before] = await db<{ at: Date; by: string | null; to: string }[]>`select e.at, u.name as by, e.detail as to from deal_events e left join users u on u.id = e.by_user where e.deal_id = ${d.id} and e.kind = 'asked' and e.at > now() - interval '3 days' order by e.id desc limit 1`;
  const [old] = await db<Conversation[]>`select v.* from conversations v where v.contact_id = ${to.id} and ${by.sees} order by (v.assignee_id = ${by.id} or v.owner_id = ${by.id} or v.owner_id = ${d.owner_id}) desc nulls last, v.last_inbound_at > now() - interval '24 hours' desc nulls last, v.last_message_at desc limit 1`;
  if (!old && (await db`select 1 from conversations where contact_id = ${to.id} limit 1`).length) throw new UserError("You can't open this person's chat. Ask the colleague who looks after them to send it.");
  const zone = await zoneFor(db, to.id), now = new Date(), day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d.due}T00:00Z`));
  const vars = [flat(to.name.split(" ")[0] || "there"), cash(Number(d.left), ws.currency), flat(d.title), day, flat(ws.pay_details)], open = windowOpen(old?.last_inbound_at ?? null);
  const [t] = open ? [] : await db<Template[]>`select * from templates where id = (select pay_template_id from workspaces where id = ${ws.id}) and status = 'APPROVED' and supported`;
  if (!open && to.opt_in === "opted_out") throw new UserError("This person opted out of messages. Please call them.");
  if (!open && !t) throw new UserError("They last wrote more than 24 hours ago, so WhatsApp needs an approved template. An admin can choose one in Settings, Bookings.");
  if (t && t.variable_count > 5) throw new UserError("The chosen template has more than five values. An admin can change it in Settings, Bookings.");
  if (t?.variable_count === 5 && !ws.pay_details) throw new UserError("The chosen template says how to pay, but nothing is filled in there. An admin can add it in Settings, Bookings.");
  const text = t ? fillVars(t.body, vars) : fillVars(PAY_TEXT, vars) + (ws.pay_details ? `\n\nHow to pay:\n${ws.pay_details}` : "");
  if (!send || (before && !again)) return { text, before: before ?? null, sent: false };
  if (+daytime(zone, now, 1) > +now) throw new UserError("It's night for this customer. Payment reminders go out between 9:00 and 20:00 their time.");
  const v = old ?? (await conversationFor(db, ws.id, to.id, await pickNumber(db, ws.id, to.id, by.id), "closed"));
  // Not an answer: if they are waiting for one, they keep waiting in the queue.
  const base = { workspaceId: ws.id, conversationId: v.id, sender: "bot" as const, authorId: by.id };
  await queueMessage(db, base, t ? { kind: "template", template: t, variables: vars.slice(0, t.variable_count) } : { kind: "text", body: text });
  await logDeal(db, d, "asked", `${vars[1]} from ${flat(to.name || "the customer")}`, by.id);
  return { text, before: null, sent: true };
}
