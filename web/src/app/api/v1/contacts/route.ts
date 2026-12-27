import { z } from "zod";
import { apiRoute } from "@/lib/api";
import { matchContact } from "@/lib/contacts";
import { takeLead } from "@/lib/leads";
import { emitConsent } from "@/lib/outgoing-webhooks";
import type { Contact } from "@/lib/types";
import { sql } from "@/lib/db";
import { UserError } from "@/lib/outbound";
import { normalizePhone, parseTags } from "@/lib/util";

export const GET = apiRoute(z.object({ phone: z.string().optional(), limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) }), async (ws, q) => ({
  contacts: await sql`select id, name, wa_id as phone, username, email, company, tags, opt_in, notes, created_at, array(select w.wa_id from contact_ways w where w.contact_id = contacts.id and w.wa_id is not null order by w.created_at) as other_phones from contacts
    where workspace_id = ${ws.id} ${q.phone ? sql`and (wa_id = ${normalizePhone(q.phone, ws.dial_code)} or id in (select contact_id from contact_ways where workspace_id = ${ws.id} and wa_id = ${normalizePhone(q.phone, ws.dial_code)}))` : sql``} order by created_at desc, id limit ${q.limit} offset ${q.offset}`,
}));

/** Creates the contact, or updates the one with this phone number. */
export const POST = apiRoute(z.object({ phone: z.string(), name: z.string().max(200).optional(), email: z.email().optional(), company: z.string().max(200).optional(), tags: z.array(z.string()).max(30).optional(), opt_in: z.boolean().optional(), lead: z.object({ source: z.string().trim().min(1).max(80), message: z.string().max(4000).optional(), number: z.string().max(80).optional() }).optional() }), async (ws, b) => {
  const phone = normalizePhone(b.phone, ws.dial_code);
  if (!phone) throw new UserError("Phone must include the country code.");
  return sql.begin(async (tx) => {
    const { contact, created } = await matchContact(tx, ws.id, { waId: phone, name: b.name }, "api");
    const tags = [...new Set([...contact.tags, ...parseTags((b.tags ?? []).join(","))])];
    // An API call can't undo a customer's own STOP, only what an API call said before.
    const optIn = b.opt_in && (contact.opt_in === "unknown" || (contact.opt_in === "opted_out" && contact.opt_in_source === "API")), optOut = b.opt_in === false && contact.opt_in !== "opted_out";
    const [now] = await tx<Contact[]>`update contacts set name = coalesce(${b.name ?? null}, name), email = coalesce(${b.email ?? null}, email), company = coalesce(${b.company ?? null}, company), tags = ${tags}
      ${optIn ? tx`, opt_in = 'opted_in', opt_in_at = now(), opt_in_source = 'API'` : optOut ? tx`, opt_in = 'opted_out', opt_in_at = now(), opt_in_source = 'API'` : tx``} where id = ${contact.id} returning *`;
    if (now.opt_in !== contact.opt_in) await emitConsent(tx, ws.id, contact.id);
    return { id: contact.id, created, opt_in: now.opt_in, ...(b.lead && { conversation_id: await takeLead(tx, ws, now, b.lead) }) };
  });
});
