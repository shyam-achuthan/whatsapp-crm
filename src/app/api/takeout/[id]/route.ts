import { agencyHeld, getUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { takeout } from "@/lib/takeout";
/** Everything one brand owns, for the day they leave. Company admins only. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await getUser(), { id } = await params;
  if (!u?.is_agency_admin) return new Response("Not allowed", { status: 403 });
  if (await agencyHeld(u)) return new Response("Turn on sign-in codes for your account first.", { status: 403 });
  const [w] = /^[0-9a-f-]{36}$/.test(id) ? await sql`select id, slug from workspaces where id = ${id}` : [];
  if (!w) return new Response("Not found", { status: 404 });
  await sql`insert into access_log (workspace_id, user_id, user_name, kind, detail) values (${w.id}, ${u.id}, ${u.name}, 'exported', 'Everything, by the company')`;
  const it = takeout(w.id);
  const body = new ReadableStream<Uint8Array>({ async pull(c) { try { const { value, done } = await it.next(); if (done) c.close(); else c.enqueue(new Uint8Array(value)); } catch (e) { console.error("[takeout]", e); c.error(e); } }, async cancel() { await it.return(undefined); } });
  return new Response(body, { headers: { "content-type": "application/gzip", "content-disposition": `attachment; filename="${w.slug}-${new Date().toISOString().slice(0, 10)}.tar.gz"`, "cache-control": "no-store" } });
}
