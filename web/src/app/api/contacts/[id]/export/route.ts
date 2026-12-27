import { record } from "@/lib/access";
import { can, getCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import { UserError } from "@/lib/outbound";
import { gather, personFiles, zip } from "@/lib/person";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx(), { id } = await params;
  if (!ctx) return new Response("Unauthorized", { status: 401 });
  if (!can(ctx.role, "admin")) return new Response("Forbidden", { status: 403 });
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const all = await gather(sql, ctx.ws.id, id).catch((e) => { if (e instanceof UserError) return null; throw e; });
  if (!all) return new Response("Not found", { status: 404 });
  await record(ctx, "exported", { contact: id, detail: "One customer's data" });
  const it = zip(personFiles(all, ctx.ws.timezone));
  const body = new ReadableStream<Uint8Array>({ async pull(s) { const { value, done } = await it.next(); if (done) s.close(); else s.enqueue(new Uint8Array(value)); }, async cancel() { await it.return(undefined); } });
  return new Response(body, { headers: { "content-type": "application/zip", "content-disposition": 'attachment; filename="customer-data.zip"', "cache-control": "no-store" } });
}
