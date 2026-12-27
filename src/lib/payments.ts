import type { Db } from "./db";
import { logDeal } from "./deals";
import { UserError } from "./outbound";
/** A cheque dated next Friday isn't money yet, and must not stop the reminder to collect it. */
export async function notLater(db: Db, tz: string, on?: string | null) {
  if (on && (await db`select 1 where ${on}::date > (now() at time zone ${tz})::date`).length) throw new UserError("That date is in the future. Record money on the day it arrives, or set a reminder to collect it.");
}
/** Records money from another system. The same ref is only ever counted once. */
export async function addPaymentRow(db: Db, ws: { id: string; timezone: string }, d: { id: string; workspace_id: string }, p: { amount: number; received_on?: string; note?: string; ref?: string }) {
  if (!p.amount) throw new UserError("A payment can't be zero. Use a minus amount for a refund.");
  await notLater(db, ws.timezone, p.received_on);
  const [row] = await db`insert into payments (workspace_id, deal_id, amount, received_on, note, ref) values (${ws.id}, ${d.id}, ${p.amount}, coalesce(${p.received_on ?? null}::date, (now() at time zone ${ws.timezone})::date), ${(p.note ?? "").slice(0, 200)}, ${p.ref ?? null})
    on conflict (workspace_id, ref) where ref is not null do nothing returning id, received_on::text as on`;
  if (!row) {
    const [was] = await db`select deal_id, amount::float8 as amount from payments where workspace_id = ${ws.id} and ref = ${p.ref!}`;
    if (was && (was.deal_id !== d.id || was.amount !== p.amount)) throw new UserError(`Payment ref ${p.ref} is already used for a different amount or deal. Give each payment its own ref.`);
  }
  if (row) await logDeal(db, d, p.amount < 0 ? "refund" : "payment", String(Math.abs(p.amount)), undefined, { on: row.on, delta: p.amount });
}
