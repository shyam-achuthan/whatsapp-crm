import { getCtx, sessionHash } from "@/lib/auth";
import { whoIs } from "@/lib/desks";
import { sql } from "@/lib/db";
import { subscribe } from "@/lib/live";

/** Tells the page the line still works. A connection can die without either side noticing, for example on a phone changing networks. */
const BEAT = "event: beat\ndata: 1\n\n";
export async function GET(req: Request) {
  const ctx = await getCtx();
  if (!ctx) return new Response("Unauthorized", { status: 401 });
  if (new URL(req.url).searchParams.has("check")) return new Response(null, { status: 204 });
  const hash = await sessionHash(), enc = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream({
    async start(ctl) {
      const write = (s: string) => { try { ctl.enqueue(enc.encode(s)); } catch { stop(); } };
      const off = await subscribe(ctx.ws.id, (e) => write(`data: ${JSON.stringify({ conversation: e.conversation, alert: e.users?.includes(ctx.user.id) ? e.text : undefined })}\n\n`));
      // An open tab is what "online" means when chats are assigned.
      const seen = async () => {
        // Signing out everywhere, a new password or losing company rights ends open pages too.
        const still = await whoIs(hash).catch(() => undefined);
        if (still === null) return stop();
        await sql`update sessions set seen_at = now() where token_hash = ${hash} and seen_at < now() - interval '5 minutes'`.catch(() => {});
        await sql`update memberships set last_seen_at = now() where workspace_id = ${ctx.ws.id} and user_id = ${ctx.user.id}`.then((r) => { if (!r.count && still && !still.is_agency_admin) stop(); }).catch(() => {});
      }; // Removed people are cut off.
      void seen();
      const beat = setInterval(() => { write(BEAT); void seen(); }, 25_000);
      stop = () => { off(); clearInterval(beat); try { ctl.close(); } catch {} };
      if (req.signal.aborted) return stop();
      req.signal.addEventListener("abort", stop);
      write(BEAT);
    },
    cancel: () => stop(),
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", "x-accel-buffering": "no" } });
}
