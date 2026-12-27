import { z } from "zod";
import { apiRoute } from "@/lib/api";
import { sql } from "@/lib/db";
import { dealFrom } from "@/lib/integrate";
import { UserError } from "@/lib/outbound";

const Body = z.object({ contact_id: z.uuid(), title: z.string().min(1).max(200).optional(), value: z.number().min(0).max(1e12).optional(), stage: z.string().optional(), move: z.boolean().default(false), ref: z.string().min(1).max(100).optional(),
  follow_up_on: z.iso.date().nullable().optional(), payment: z.object({ amount: z.number().min(-1e12).max(1e12), received_on: z.iso.date().optional(), note: z.string().max(200).optional(), ref: z.string().min(1).max(100).optional() }).optional() });
/** Creates a deal, or brings one up to date by `ref`, or by `move` for the contact's latest open deal. */
export const POST = apiRoute(Body, async (ws, b) => {
  const [c] = await sql<{ id: string; name: string }[]>`select id, name from contacts where id = ${b.contact_id} and workspace_id = ${ws.id}`;
  if (!c) throw new UserError("Contact not found.");
  return sql.begin((tx) => dealFrom(tx, ws, c, b));
});
