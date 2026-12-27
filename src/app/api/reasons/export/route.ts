import { can, getCtx } from "@/lib/auth";
import { record } from "@/lib/access";
import { sql } from "@/lib/db";
import { csvCell } from "@/lib/util";
/** Counts only, by month and group, so it can be shared without any customer's details. */
export async function GET() {
  const c = await getCtx();
  if (!c || !can(c.role, "admin")) return new Response("Not allowed", { status: 403 });
  const rows = await sql`select to_char(date_trunc('month', r.at at time zone ${c.ws.timezone}), 'YYYY-MM') as month, coalesce(t.name, 'Removed group') as team, r.reason, count(*)::int as n, count(distinct r.contact_id)::int as people from chat_reasons r left join teams t on t.id = r.team_id where r.workspace_id = ${c.ws.id} group by 1, 2, 3 order by 1 desc, 2, 4 desc`;
  await record(c, "exported", { detail: "What customers write about" });
  const csv = ["Month,Group,Reason,Chats,Customers", ...rows.map((r) => [r.month, r.team, r.reason, r.n, r.people].map(csvCell).join(","))].join("\r\n");
  return new Response("\ufeff" + csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="what-customers-write-about.csv"', "cache-control": "no-store" } });
}
