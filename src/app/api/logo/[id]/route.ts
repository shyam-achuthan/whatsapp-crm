import { sql } from "@/lib/db";
import { loadFile, sniffImage } from "@/lib/storage";

/** Public, because the sign-in page shows it. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const [w] = await sql`select logo_file from workspaces where id = ${id}`;
  if (!w?.logo_file) return new Response("Not found", { status: 404 });
  const data = await loadFile(w.logo_file);
  return new Response(new Uint8Array(data), { headers: { "content-type": sniffImage(data) ?? "application/octet-stream", "x-content-type-options": "nosniff", "cache-control": "public, max-age=3600" } });
}
