import { mayTry, record } from "@/lib/access";
import { can, getCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import { BASES, readView, spanText } from "@/lib/period";
import { exportDeals, todayIn } from "@/lib/pipeline";
import { csvCell } from "@/lib/util";
/** The pipeline table as a file: the same deals, in the same order, on all pages. */
export async function GET(req: Request) {
  const c = await getCtx();
  if (!c || !can(c.role, "admin")) return new Response("Not allowed", { status: 403 });
  if (c.ws.hidden.includes("pipeline")) return new Response("Not found", { status: 404 });
  const today = todayIn(c.ws.timezone), v = readView({ ...Object.fromEntries(new URL(req.url).searchParams), view: "table" }, today);
  const { columns, rows } = await exportDeals(c, v, !v.q || (await mayTry(c, v.q)));
  const [stage] = v.stage ? await sql`select name from stages where id = ${v.stage} and workspace_id = ${c.ws.id}` : [];
  await record(c, "exported", { detail: [`${rows.length} ${rows.length === 1 ? "deal" : "deals"}`, v.span && `${BASES[v.by].toLowerCase()} ${spanText(v.span)}`, stage?.name, v.q && `matching ${v.q}`].filter(Boolean).join(", ") });
  const csv = [columns, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n"), name = ["deals", v.span ? [v.span.from, v.span.to].filter(Boolean).join("-to-") : today].join("-");
  return new Response("\ufeff" + csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${name}.csv"`, "cache-control": "no-store" } });
}
