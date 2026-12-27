import { z } from "zod";
import { apiRoute } from "@/lib/api";
import { conversationFor, matchContact, pickNumber } from "@/lib/contacts";
import { sql } from "@/lib/db";
import { lineOf } from "@/lib/integrate";
import { queueMessage, UserError } from "@/lib/outbound";
import type { Contact, Template } from "@/lib/types";
import { normalizePhone } from "@/lib/util";

const Body = z.object({ from: z.string().optional(),  phone: z.string().optional(), contact_id: z.uuid().optional(), text: z.string().max(4096).optional(),
  template: z.object({ name: z.string(), language: z.string().default("en"), variables: z.array(z.string()).default([]) }).optional() })
  .refine((b) => !!b.text !== !!b.template, "Send either text or template").refine((b) => !!b.phone !== !!b.contact_id, "Send either phone or contact_id");

export const POST = apiRoute(Body, async (ws, b) => {
  const phone = b.phone && normalizePhone(b.phone, ws.dial_code);
  if (b.phone && !phone) throw new UserError("Phone must include the country code.");
  return sql.begin(async (tx) => {
    let contact: Contact | undefined;
    if (b.contact_id) [contact] = await tx<Contact[]>`select * from contacts where id = ${b.contact_id} and workspace_id = ${ws.id}`;
    else contact = (await matchContact(tx, ws.id, { waId: phone! }, "api")).contact;
    if (!contact) throw new UserError("Contact not found.");
    const line = b.from ? await lineOf(tx, ws, b.from) : await pickNumber(tx, ws.id, contact.id);
    const conv = await conversationFor(tx, ws.id, contact.id, line, "closed"); // A new chat stays out of the inbox until they answer.
    const base = { workspaceId: ws.id, conversationId: conv.id, sender: "api" as const };
    if (b.text) return { id: await queueMessage(tx, base, { kind: "text", body: b.text }), status: "queued" };
    const [t] = await tx<Template[]>`select * from templates where workspace_id = ${ws.id} and name = ${b.template!.name} and language = ${b.template!.language}`;
    if (!t) throw new UserError("Template not found.");
    if (t.category === "MARKETING" && contact.opt_in !== "opted_in") throw new UserError("Marketing templates can only go to opted-in contacts.");
    return { id: await queueMessage(tx, base, { kind: "template", template: t, variables: b.template!.variables }), status: "queued" };
  });
});

/** Reads messages in the order they were stored, to catch up after an outage or check one that was sent. */
export const GET = apiRoute(z.object({ id: z.uuid().optional(), contact_id: z.uuid().optional(), after: z.string().regex(/^\d{1,18}$/).default("0"), limit: z.coerce.number().int().min(1).max(200).default(50) }), async (ws, q) => {
  const messages = await sql`select m.id, m.seq::text as cursor, m.conversation_id, v.contact_id, case m.direction when 'in' then 'received' else 'sent' end as direction, m.sender, m.kind, m.body as text, m.status, m.error, m.created_at as at from messages m join conversations v on v.id = m.conversation_id
    where m.workspace_id = ${ws.id} and m.direction <> 'note' and m.seq > ${q.after} ${q.id ? sql`and m.id = ${q.id}` : sql``} ${q.contact_id ? sql`and v.contact_id = ${q.contact_id}` : sql``} order by m.seq limit ${q.limit}`;
  return { messages, next: messages.at(-1)?.cursor ?? q.after };
});
