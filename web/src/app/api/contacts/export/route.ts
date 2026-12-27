import { record } from "@/lib/access";
import { can, getCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import { csvCell } from "@/lib/util";

export async function GET() {
  const ctx = await getCtx();
  if (!ctx) return new Response("Unauthorized", { status: 401 });
  if (!can(ctx.role, "admin")) return new Response("Forbidden", { status: 403 });
  const rows = await sql`select name, wa_id, username, email, company, tags, opt_in, opt_in_at, opt_in_source, notes, created_at, array(select w.wa_id from contact_ways w where w.contact_id = contacts.id and w.wa_id is not null order by w.created_at) as also from contacts where workspace_id = ${ctx.ws.id} order by created_at`;
  await record(ctx, "exported", { detail: `${rows.length} contacts` });
  const csv = ["name,phone,username,email,company,tags,opt_in,opt_in_at,opt_in_source,notes,created_at,other_numbers",
    ...rows.map((r) => [r.name, r.wa_id, r.username, r.email, r.company, r.tags.join(";"), r.opt_in, r.opt_in_at?.toISOString() ?? "", r.opt_in_source, r.notes, r.created_at.toISOString(), r.also.join(";")].map(csvCell).join(","))].join("\r\n");
  return new Response("\uFEFF" + csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="contacts.csv"' } });
}
