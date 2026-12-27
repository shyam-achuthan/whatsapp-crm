import { book, setStatus } from "./bookings";
import { matchContact } from "./contacts";
import { sql } from "./db";
import { alertAdmins } from "./routing";
import type { Workspace } from "./types";
import { digits, normalizePhone } from "./util";

const DIAL: Record<string, string> = { IN: "91", US: "1", CA: "1", GB: "44", AE: "971", SA: "966", SG: "65", AU: "61", NP: "977", BD: "880", LK: "94", MY: "60", ID: "62", ZA: "27", NG: "234", KE: "254", DE: "49", FR: "33", ES: "34", IT: "39" };
/** Shop checkouts often drop the country code. It is added only when the delivery country makes it certain. */
export function shopPhone(raw: unknown, country: unknown): string | null {
  const text = String(raw ?? "").trim(), d = digits(text), code = DIAL[String(country ?? "")];
  if (!d) return null;
  if (text.startsWith("+") || text.startsWith("00")) return normalizePhone(text);
  if (!code) return null;
  if (d.startsWith(code) && d.length > 10) return normalizePhone(d);
  const local = d.replace(/^0/, "");
  return local.length >= 7 && local.length <= 11 ? code + local : null;
}
/** Cash-on-delivery orders are asked to confirm. Paid orders need no question, so they are left alone. */
export async function shopOrder(ws: Workspace, topic: string, o: any) {
  const ref = String(o?.id ?? ""), name = String(o?.name ?? `#${ref}`);
  if (!ref) return "ignored";
  if (topic === "orders/cancelled") {
    const [b] = await sql`select id from bookings where workspace_id = ${ws.id} and kind = 'order' and ref = ${ref} and status in ('waiting','confirmed','change')`;
    if (b) await sql.begin((tx) => setStatus(tx, ws, b.id, "cancelled"));
    return b ? "cancelled" : "ignored";
  }
  const cod = (o.payment_gateway_names ?? []).some((g: unknown) => /\bcod\b|cash/i.test(String(g)));
  if (topic !== "orders/create" || !cod || o.financial_status === "paid" || o.cancelled_at) return "ignored";
  const to = o.shipping_address ?? o.billing_address ?? o.customer?.default_address ?? {};
  const phone = [to.phone, o.phone, o.customer?.phone].map((p) => shopPhone(p, to.country_code)).find(Boolean);
  if (!phone) { await alertAdmins(sql, ws.id, `Order ${name} has no usable phone number, so nobody was asked to confirm it.`); return "no phone"; }
  return sql.begin(async (tx) => {
    const { contact } = await matchContact(tx, ws.id, { waId: phone, name: String(to.name ?? "").slice(0, 200) }, "shopify");
    const r = await book(tx, ws, { contactId: contact.id, kind: "order", title: name, detail: [to.address1, to.city, to.zip].filter(Boolean).join(", "), ref, value: Number(o.total_price) || null });
    return r.created ? "created" : "already known";
  });
}
