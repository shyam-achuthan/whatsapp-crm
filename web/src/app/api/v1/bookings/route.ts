import { z } from "zod";
import { apiRoute } from "@/lib/api";
import { bookingFrom } from "@/lib/integrate";
import { matchContact } from "@/lib/contacts";
import { sql } from "@/lib/db";
import { UserError } from "@/lib/outbound";
import { normalizePhone } from "@/lib/util";

const Body = z.object({ kind: z.enum(["visit", "order"]), phone: z.string(), name: z.string().max(200).optional(), title: z.string().min(1).max(120), detail: z.string().max(200).optional(), at: z.iso.datetime({ offset: true }).optional(), value: z.number().min(0).optional(), ref: z.string().min(1).max(100).optional(), from: z.string().max(80).optional(), status: z.literal("cancelled").optional() })
  .refine((b) => b.kind === "order" || !!b.at || !!b.status, "A visit needs at, a date and time with an offset");
/** Adds a visit or order for the customer to confirm. Sending the same ref again moves or cancels the first one. */
export const POST = apiRoute(Body, async (ws, b) => {
  const phone = normalizePhone(b.phone, ws.dial_code);
  if (!phone) throw new UserError("Phone must include the country code.");
  return sql.begin(async (tx) => {
    const { contact } = await matchContact(tx, ws.id, { waId: phone, name: b.name }, "api");
    return bookingFrom(tx, ws, contact, b);
  });
});
export const GET = apiRoute(z.object({ ref: z.string().optional(), status: z.enum(["waiting", "confirmed", "change", "cancelled", "done", "no_show"]).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) }), async (ws, q) => ({
  bookings: await sql`select b.id, b.kind, b.ref, b.title, b.detail, b.at, b.value::float8 as value, b.status, c.name, c.wa_id as phone from bookings b join contacts c on c.id = b.contact_id
    where b.workspace_id = ${ws.id} ${q.ref ? sql`and b.ref = ${q.ref}` : sql``} ${q.status ? sql`and b.status = ${q.status}` : sql``} order by b.created_at desc limit ${q.limit}`,
}));
