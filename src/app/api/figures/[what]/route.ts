import { can, getCtx } from "@/lib/auth";
import { record } from "@/lib/access";
import { FIGURES, figureRows } from "@/lib/look";
import { csvCell } from "@/lib/util";
const NAMES = { won: "Deals won", received: "Money received", replies: "Replies", changes: "Changes after the month" };
/** The list behind a figure, so anyone can add it up themselves. */
export async function GET(req: Request, { params }: { params: Promise<{ what: string }> }) {
  const c = await getCtx();
  if (!c || !can(c.role, "admin")) return new Response("Not allowed", { status: 403 });
  const { what } = await params, kind = FIGURES.find((x) => x === what);
  if (!kind || (kind !== "replies" && c.ws.hidden.includes("pipeline"))) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams, month = /^\d{4}-(0[1-9]|1[0-2])$/.exec(q.get("month") ?? "")?.[0], from = month ? `${month}-01` : (q.get("from") ?? ""), to = month ? new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).toISOString().slice(0, 10) : (q.get("to") ?? ""), ok = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(+new Date(s));
  if (q.has("month") && !month) return new Response("Choose the month again", { status: 400 });
  if ((from || to) && !(ok(from) && ok(to) && from <= to)) return new Response("Choose the dates again", { status: 400 });
  const rows = await figureRows(c.ws.id, c.ws.timezone, kind, from ? { from, to } : null);
  const span = month ?? (from ? `${from} to ${to}` : "last 30 days");
  await record(c, "exported", { detail: `${NAMES[kind]}, ${span}` });
  const cols = rows.columns.map((x) => x.name), csv = [cols, ...rows.map((r) => cols.map((k) => r[k] ?? ""))].map((r) => r.map(csvCell).join(",")).join("\r\n");
  return new Response("\ufeff" + csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${NAMES[kind].toLowerCase().replaceAll(" ", "-")}-${span.replaceAll(" ", "-")}.csv"`, "cache-control": "no-store" } });
}
