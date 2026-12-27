import { can, currentDesk, requireCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import type { Tool } from "@/lib/tools";
import { isAvailable, isOnline } from "@/lib/routing";
import type { PhoneLine, Template } from "@/lib/types";
import { listChats, loadChat } from "@/lib/inbox";
import { InboxView } from "./view";
export const metadata = { title: "Inbox" };

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ c?: string; f?: string; q?: string; m?: string; n?: string }> }) {
  const ctx = await requireCtx(), { ws, user, role } = ctx;
  const p = await searchParams;
  // Open at one message instead of the newest: from search, a review or "Show older messages".
  const mark = /^\d{1,18}$/.test(p.m ?? "") ? p.m! : null;
  const list = await listChats(ctx, { f: p.f, q: p.q, size: Math.max(100, Number(p.n) || 100) });
  const [team, templates, quick, groups, numbers, tools] = await Promise.all([
    sql<{ id: string; name: string; available: boolean; online: boolean }[]>`select u.id, u.name, ${isAvailable(sql)} as available, ${isOnline(sql)} as online from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} order by u.name`,
    sql<Template[]>`select * from templates where workspace_id = ${ws.id} and status = 'APPROVED' and (supported or header is not null) order by name`,
    sql<{ id: string; shortcut: string; body: string; file: string | null }[]>`select id, shortcut, body, case when file is not null then file_name end as file from quick_replies where workspace_id = ${ws.id} order by shortcut`,
    sql<{ id: string; name: string }[]>`select id, name from teams where workspace_id = ${ws.id} order by is_default desc, name`,
    sql<PhoneLine[]>`select * from numbers where workspace_id = ${ws.id} and active order by is_default desc, label`,
    sql<Tool[]>`select t.*, s.name as server from tools t join tool_servers s on s.id = t.server_id where t.workspace_id = ${ws.id} and t.access <> 'off' and s.enabled order by t.title`,
  ]);
  const open = p.c ? await loadChat(ctx, p.c, mark) : null;
  return <InboxView reasons={ws.reasons} desk={!!(await currentDesk())} canBook={!ws.hidden.includes("bookings")} canRemind={!ws.hidden.includes("pipeline")} admin={can(role, "admin")} missing={!!p.c && !open} rows={list.rows} size={list.size} moreRows={list.more} open={open} paused={list.paused} filter={list.filter} q={list.q} team={team} groups={groups} numbers={numbers} tools={tools} me={user.id} templates={templates} quick={quick} simulator={ws.wa_mode === "simulator"} aiGlobal={ws.ai_enabled} currency={ws.currency} />;
}
