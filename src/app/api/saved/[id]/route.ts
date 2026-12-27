import { getCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import { loadFile } from "@/lib/storage";

/** The file of a quick reply. Always a download, so nothing in it runs on our address. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx(), { id } = await params;
  if (!ctx) return new Response("Unauthorized", { status: 401 });
  const [q] = /^[0-9a-f-]{36}$/.test(id) ? await sql`select file, file_name, file_mime from quick_replies where id = ${id} and workspace_id = ${ctx.ws.id} and file is not null` : [];
  const data = q && (await loadFile(q.file).catch(() => null));
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "content-type": q.file_mime || "application/octet-stream", "x-content-type-options": "nosniff", "cache-control": "no-store", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(q.file_name)}` } });
}
