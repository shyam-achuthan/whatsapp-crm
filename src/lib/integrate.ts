import { addPaymentRow } from "./payments";
import { book, flat, reschedule, setStatus, tellStaff, type Booking } from "./bookings";
import { conversationFor, pickNumber } from "./contacts";
import type { Db } from "./db";
import { createDeal, moveTo } from "./deals";
import { UserError } from "./outbound";
import type { Contact, Workspace } from "./types";
import { normalizePhone } from "./util";

/** One of the workspace's numbers, by its label or phone number. */
export async function lineOf(db: Db, ws: Workspace, name: string) {
  const [n] = await db`select id from numbers where workspace_id = ${ws.id} and active and (lower(label) = lower(${name.trim()}) or regexp_replace(coalesce(display_phone, ''), '\\D', '', 'g') = ${normalizePhone(name, ws.dial_code) ?? "-"}) limit 1`;
  if (!n) throw new UserError(`You have no active number called ${name}.`);
  return n.id as string;
}

export interface DealIn { /** Only left out when the ref is known. The deal then stays where it is. */ stage?: string; title?: string; value?: number; move?: boolean; ref?: string; follow_up_on?: string | null; payment?: { amount: number; received_on?: string; note?: string; ref?: string } }
/** Adds or moves a deal for another system. A sale that was already won is never reopened, renamed or repriced from outside. */
export async function dealFrom(db: Db, ws: Workspace, contact: Pick<Contact, "id" | "name">, b: DealIn) {
  await db`select pg_advisory_xact_lock(hashtext(${`deal:${contact.id}`}))`;
  type Row = { id: string; workspace_id: string; contact_id: string; stage_id: string; kind: string };
  const find = async (where: ReturnType<Db>) => (await db<Row[]>`select d.id, d.workspace_id, d.contact_id, d.stage_id, s.kind from deals d join stages s on s.id = d.stage_id where d.workspace_id = ${ws.id} and ${where} order by d.created_at desc limit 1`)[0];
  let d: Row | undefined = b.ref ? await find(db`d.ref = ${b.ref}`) : undefined;
  const [s] = b.stage === undefined ? (d ? [{ id: d.stage_id, kind: d.kind }] : []) : await db`select id, kind from stages where workspace_id = ${ws.id} and lower(name) = lower(${b.stage})`;
  if (!s) throw new UserError(b.stage === undefined ? "A new deal needs a stage. It can only be left out for a ref that already exists." : "Stage not found.");
  if (d && d.contact_id !== contact.id) throw new UserError("That ref belongs to another customer's deal.");
  if (!d && b.move) {
    d = await find(db`d.contact_id = ${contact.id} and s.kind = 'open' ${b.ref ? db`and d.ref is null` : db``}`);
    // Without a ref, saying "won" twice means the same sale, not a second one.
    if (!d && !b.ref && s.kind !== "open") {
      const last = await find(db`d.contact_id = ${contact.id}`);
      if (last?.kind === "won" && last.stage_id !== s.id) throw new UserError("This customer's latest deal is already won. Change it in the pipeline.");
      if (last && (last.stage_id === s.id || last.kind === "lost")) d = last;
    }
  }
  const moved = !!d;
  if (d?.kind === "won") { if (d.stage_id !== s.id) throw new UserError("That deal is already won. Change it in the pipeline."); }
  else if (d) {
    await db`update deals set value = coalesce(${b.value ?? null}, value), title = coalesce(${b.title ?? null}, title), ref = coalesce(ref, ${b.ref ?? null}) where id = ${d.id}`;
    await moveTo(db, d.id, s.id, ws.id);
  } else {
    d = { ...(await createDeal(db, { wsId: ws.id, contactId: contact.id, stageId: s.id, title: b.title ?? (contact.name || "New deal"), value: b.value })), kind: s.kind };
    if (b.ref) await db`update deals set ref = ${b.ref} where id = ${d.id}`;
  }
  if (b.follow_up_on !== undefined) await db`update deals set follow_up_on = ${b.follow_up_on} where id = ${d.id} and won_at is null and lost_at is null`;
  if (b.payment) await addPaymentRow(db, ws, d, b.payment);
  return { id: d.id, moved };
}

export interface BookingIn { kind: Booking["kind"]; title: string; detail?: string; at?: string; value?: number; ref?: string; from?: string; status?: "cancelled" }
/** Books, or brings an earlier booking with the same ref up to date. A new time is told to the customer. */
export async function bookingFrom(db: Db, ws: Workspace, contact: Contact, b: BookingIn) {
  const [old] = b.ref ? await db<Booking[]>`select * from bookings where workspace_id = ${ws.id} and kind = ${b.kind} and ref = ${b.ref} for update` : [];
  const chat = async () => (await conversationFor(db, ws.id, contact.id, b.from ? await lineOf(db, ws, b.from) : await pickNumber(db, ws.id, contact.id), "closed")).id;
  const out = (x: Booking, created: boolean, more = {}) => ({ id: x.id, status: x.status, at: x.at, created, ...more });
  if (!old) {
    if (b.status) throw new UserError("There is no booking with that ref to cancel.");
    const r = await book(db, ws, { contactId: contact.id, conversationId: await chat(), kind: b.kind, title: b.title, detail: b.detail, at: b.at ? new Date(b.at) : null, value: b.value, ref: b.ref });
    return out(r.booking, r.created);
  }
  if (old.contact_id !== contact.id) throw new UserError("That ref belongs to another customer's booking.");
  if (b.status === "cancelled") {
    if (old.status === "cancelled") return out(old, false);
    const gone = await setStatus(db, ws, old.id, "cancelled");
    await tellStaff(db, ws, gone, undefined, "Cancelled");
    return out(gone, false);
  }
  const title = flat(b.title).slice(0, 120), value = b.value ?? (old.value === null ? null : Number(old.value)), moving = b.kind === "visit" && !!b.at && +new Date(b.at) !== +old.at!, place = b.kind === "visit" && b.detail !== undefined && flat(b.detail || "").replace(/^-$/, "").slice(0, 200) !== old.detail, differs = place || title !== old.title || value !== (old.value === null ? null : Number(old.value));
  // They were asked about the old words and price, so a silent change would have them confirm something else.
  if (differs && !moving && (old.asked_at || old.status !== "waiting")) throw new UserError("The customer has already been asked about this booking. Cancel it and send the new one with another ref.");
  if (differs || (b.detail !== undefined && b.detail !== old.detail)) await db`update bookings set title = ${title}, value = ${value}, detail = ${flat(b.detail ?? old.detail).replace(/^-$/, "").slice(0, 200)} where id = ${old.id}`;
  if (b.kind === "visit" && b.at && +new Date(b.at) !== +old.at!) {
    await db`update bookings set detail = ${(b.detail ?? old.detail).slice(0, 200)}, conversation_id = ${old.conversation_id ?? (await chat())} where id = ${old.id}`;
    const r = await reschedule(db, ws, old.id, new Date(b.at), undefined, true);
    const [now] = await db<Booking[]>`select * from bookings where id = ${old.id}`;
    return out(now, false, { moved: true, customer_told: r.told });
  }
  return out({ ...old, title }, false);
}
