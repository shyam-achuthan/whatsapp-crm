import { appRoute } from "@/lib/app-api";
import { listChats } from "@/lib/inbox";

/** The inbox, most urgent first. ?f= is one of the website's filters, ?q= searches. */
export const GET = appRoute(async (ctx, req) => {
  const p = new URL(req.url).searchParams, l = await listChats(ctx, { f: p.get("f") ?? "", q: p.get("q") ?? "", size: Math.min(500, Number(p.get("size")) || 50) });
  return { chats: l.rows, more: l.more, paused: l.paused };
});
