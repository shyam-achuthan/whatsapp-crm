import { seesChat } from "@/lib/access";
import { currentDesk, getCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import { loadFile } from "@/lib/storage";

const INLINE = /^(image\/(png|jpeg|webp|gif)|audio\/[\w.+-]+|video\/(mp4|3gpp|webm))/;
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const [m] = await sql`select m.media_file, m.media_mime, m.media_name from messages m join conversations v on v.id = m.conversation_id where m.id = ${id} and m.workspace_id = ${ctx.ws.id} and ${seesChat(ctx)}`;
  if (!m?.media_file) return new Response("Not found", { status: 404 });
  const mime = m.media_mime ?? "application/octet-stream";
  // Anything a browser could execute is downloaded, never rendered on our origin.
  const inline = INLINE.test(mime);
  return new Response(new Uint8Array(await loadFile(m.media_file)), { headers: {
    "content-type": inline ? mime : "application/octet-stream", "x-content-type-options": "nosniff", // On a shared screen the next person must not find the last person's files in the browser.
    "cache-control": (await currentDesk()) ? "no-store" : "private, max-age=86400",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(m.media_name ?? "file")}`,
  } });
}
