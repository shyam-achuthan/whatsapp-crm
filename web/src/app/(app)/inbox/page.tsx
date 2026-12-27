import { cloak, matchesNumber, openChat, record, seesChat, mayTry } from "@/lib/access";
import { castOf } from "@/lib/broadcasts";
import { can, currentDesk, requireCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import type { Tool } from "@/lib/tools";
import { isAvailable, isOnline } from "@/lib/routing";
import { UserError } from "@/lib/outbound";
import type { Contact, Conversation, Message, PhoneLine, Template } from "@/lib/types";
import { type LaterRow, InboxView, type Ev, type Row } from "./view";
import { sameTime, theirZone } from "@/lib/zones";
export const metadata = { title: "Inbox" };

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ c?: string; f?: string; q?: string; m?: string; n?: string }> }) {
  const ctx = await requireCtx(), { ws, user, role } = ctx;
  const p = await searchParams;
  const f = ["mine", "late", "unassigned", "waiting", "failed", "closed", "closing", "casts"].includes(p.f ?? "") ? p.f! : "open";
  const q = (p.q ?? "").trim().slice(0, 100);
  const tries = !q || (await mayTry(ctx, q));
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  // Open at one message instead of the newest: from search, a review or "Show older messages".
  const mark = /^\d{1,18}$/.test(p.m ?? "") ? p.m! : null;
  const size = Math.min(1000, Math.max(100, Math.floor(Number(p.n)) || 100));
  const rows = await sql<Row[]>`select v.id, ${q ? sql`h.seq::text as hit, h.said` : sql`null as hit, null as said`}, v.status, v.preview, v.unread, v.needs_human, v.ai_on, v.last_message_at, v.last_inbound_at, c.name, c.username, c.wa_id, v.waiting_since, v.target_at, v.promised, v.escalated_at, v.needs_human or not v.ai_on or not ${ws.ai_enabled} as human, u.name as assignee, coalesce(v.assignee_id = ${user.id}, false) as mine, case when v.owner_id <> v.assignee_id then o.name end as owner, n.label as number, ${castOf(sql)} as cast
    from conversations v join contacts c on c.id = v.contact_id left join users u on u.id = v.assignee_id left join users o on o.id = v.owner_id join numbers n on n.id = v.number_id
      ${q ? sql`left join (select distinct on (m.conversation_id) m.conversation_id, m.seq, case when m.body ilike ${like} then m.body else m.transcript end as said from messages m where m.workspace_id = ${ws.id} and (m.body ilike ${like} or m.transcript ilike ${like}) order by m.conversation_id, m.seq desc) h on h.conversation_id = v.id` : sql``}
    where v.workspace_id = ${ws.id} and ${seesChat(ctx)} ${f === "failed" || (q && f === "open") ? sql`` : sql`and v.status = ${f === "closed" ? "closed" : "open"}`}
      ${f === "failed" ? sql`and exists (select 1 from messages m where m.conversation_id = v.id and m.direction = 'out' and m.status = 'failed' and m.created_at > now() - interval '24 hours')` : f === "mine" ? sql`and v.assignee_id = ${user.id}` : f === "unassigned" ? sql`and v.assignee_id is null` : f === "late" ? sql`and v.target_at < now()` : f === "casts" ? sql`and ${castOf(sql)} is not null` : f === "closing" ? sql`and v.waiting_since is not null and (v.needs_human or not v.ai_on or not ${ws.ai_enabled}) and v.last_inbound_at between now() - interval '24 hours' and now() - interval '20 hours'` : f === "waiting" ? sql`and (v.needs_human or (v.waiting_since is not null and (not v.ai_on or not ${ws.ai_enabled})))` : sql``}
      ${q ? sql`and (c.name ilike ${like} or ${matchesNumber(ctx, tries ? q : "")} or c.username ilike ${like} or h.seq is not null)` : sql``}
    order by ${f === "closing" ? sql`v.last_inbound_at,` : sql``} (v.waiting_since is not null and (v.needs_human or not v.ai_on or not ${ws.ai_enabled})) desc, case when v.needs_human or not v.ai_on or not ${ws.ai_enabled} then v.target_at end nulls last, v.last_message_at desc, v.id limit ${size + 1}`;
  if (q) await record(ctx, "searched", { detail: q, within: 30 });
  const [team, templates, quick, groups, numbers, tools] = await Promise.all([
    sql<{ id: string; name: string; available: boolean; online: boolean }[]>`select u.id, u.name, ${isAvailable(sql)} as available, ${isOnline(sql)} as online from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} order by u.name`,
    sql<Template[]>`select * from templates where workspace_id = ${ws.id} and status = 'APPROVED' and (supported or header is not null) order by name`,
    sql<{ id: string; shortcut: string; body: string; file: string | null }[]>`select id, shortcut, body, case when file is not null then file_name end as file from quick_replies where workspace_id = ${ws.id} order by shortcut`,
    sql<{ id: string; name: string }[]>`select id, name from teams where workspace_id = ${ws.id} order by is_default desc, name`,
    sql<PhoneLine[]>`select * from numbers where workspace_id = ${ws.id} and active order by is_default desc, label`,
    sql<Tool[]>`select t.*, s.name as server from tools t join tool_servers s on s.id = t.server_id where t.workspace_id = ${ws.id} and t.access <> 'off' and s.enabled order by t.title`,
  ]);
  let open: { conv: Conversation; clock: { zone: string; guess: boolean } | null; contact: Contact; messages: (Message & { author: string | null; behalf: string | null })[]; events: Ev[]; others: { id: string; label: string; waiting: boolean }[]; kin: { id: string; name: string; waiting: Date | null; said: Date | null; by: string | null }[]; deals: { id: string; title: string; value: string; stage: string; kind: string; due: string | null; whose: string | null }[]; later: LaterRow[]; bookings: { id: string; title: string; kind: string; status: string; at: Date | null; user_id: string | null }[]; more: boolean; newer: boolean; mark: string | null; reason: string | null; repeats: { reason: string; n: number }[] } | null = null;
  if (/^[0-9a-f-]{36}$/.test(p.c ?? "")) {
    const conv = await openChat(ctx, p.c!).catch((e) => { if (e instanceof UserError) return null; throw e; });
    if (conv) {
      await record(ctx, "opened", { contact: conv.contact_id, within: 30 });
      const part = (which: ReturnType<typeof sql>, limit: number, down: boolean) => sql<(Message & { author: string | null; behalf: string | null })[]>`select * from (select m.*, u.name as author, b.name as behalf from messages m left join users u on u.id = m.author_id left join users b on b.id = m.on_behalf_of where conversation_id = ${conv.id} ${which} order by seq ${down ? sql`desc` : sql``} limit ${limit}) t order by seq`;
      const [upTo, after] = await Promise.all([part(mark ? sql`and seq <= ${mark}` : sql``, mark ? 61 : 201, true), mark ? part(sql`and seq > ${mark}`, 141, false) : []]);
      const more = upTo.length > (mark ? 60 : 200), newer = after.length > 140, messages = [...upTo.slice(more ? 1 : 0), ...after.slice(0, 140)].map((m) => ({ ...m, wa_message_id: null, payload: m.payload?.buttons ? { buttons: m.payload.buttons } : null })); // WhatsApp's own message ID contains the customer's number.
      const since = more ? messages[0]?.created_at ?? null : null, until = newer ? messages.at(-1)!.created_at : null;
      const [[contact], deals, events, others, bookings, later, why, repeats, kin] = await Promise.all([
        sql<(Contact & { zone: string; guess: boolean })[]>`select c.*, ${theirZone(sql)} as zone, c.timezone is null and exists (select 1 from dial_zones d where d.about and d.zone = ${theirZone(sql)}) as guess, (select w.wa_id from contact_ways w where w.id = ${conv.way_id}) as reach from contacts c join workspaces w on w.id = c.workspace_id where c.id = ${conv.contact_id}`,
        sql<{ id: string; title: string; value: string; stage: string; kind: string; due: string | null; whose: string | null }[]>`select d.id, d.title, d.value, s.name as stage, s.kind, d.follow_up_on::text as due, case when d.contact_id <> ${conv.contact_id} then (select coalesce(nullif(name, ''), 'someone else') from contacts where id = d.contact_id) end as whose from deals d join stages s on s.id = d.stage_id where d.id in (select id from deals where contact_id = ${conv.contact_id} union all select deal_id from deal_people where contact_id = ${conv.contact_id}) order by (s.kind = 'open') desc, (coalesce(d.owner_id, d.won_by) = ${user.id}) desc nulls last, d.moved_at desc`,
        sql<Ev[]>`select * from (select e.id, e.kind, e.note, e.at, f.name as from, t.name as to, b.name as by from conversation_events e left join users f on f.id = e.from_user left join users t on t.id = e.to_user left join users b on b.id = e.by_user where e.conversation_id = ${conv.id} ${since ? sql`and e.at >= ${since}` : sql``} ${until ? sql`and e.at <= ${until}` : sql``} order by e.id desc limit 100) x order by id`,
        sql<{ id: string; label: string; waiting: boolean }[]>`select v.id, n.label, v.status = 'open' and v.waiting_since is not null as waiting from conversations v join numbers n on n.id = v.number_id where v.contact_id = ${conv.contact_id} and v.id <> ${conv.id} and ${seesChat(ctx)} order by v.last_message_at desc`,
        sql<{ id: string; title: string; kind: string; status: string; at: Date | null; user_id: string | null }[]>`select id, title, kind, status, at, user_id from bookings where contact_id = ${conv.contact_id} order by coalesce(at, created_at) desc limit 5`,
        sql<LaterRow[]>`select l.id, l.body, l.send_at, l.status, l.problem, t.body as template, l.variables, u.name as author from later_messages l left join templates t on t.id = l.template_id left join users u on u.id = l.author_id where l.conversation_id = ${conv.id} and l.status in ('waiting','held') order by l.send_at`,
        sql<{ reason: string }[]>`select reason from chat_reasons where conversation_id = ${conv.id} and at > coalesce(${conv.last_inbound_at}::timestamptz, now() - interval '1 day') order by id desc limit 1`,
        sql<{ reason: string; n: number }[]>`select reason, count(*)::int as n from chat_reasons where contact_id = ${conv.contact_id} and at > now() - interval '30 days' group by 1 having count(*) > 1 order by 2 desc limit 3`,
        // A mother and a father asking the same thing shouldn't get two answers. Only chats this person may open, and only while something is going on there.
        sql<{ id: string; name: string; waiting: Date | null; said: Date | null; by: string | null }[]>`with on_deal as (select d.id, d.contact_id from deals d join stages s on s.id = d.stage_id where s.kind = 'open' and d.id in (select id from deals where contact_id = ${conv.contact_id} union all select deal_id from deal_people where contact_id = ${conv.contact_id})),
            folk as (select contact_id from on_deal union select p.contact_id from deal_people p join on_deal o on o.id = p.deal_id)
          select * from (select distinct on (v.contact_id) v.id, coalesce(nullif(c.name, ''), '@' || c.username, 'Number ending ' || right(c.wa_id, 4), 'Someone') as name, case when v.status = 'open' then v.waiting_since end as waiting, r.created_at as said, coalesce(split_part(r.author, ' ', 1), 'The AI') as by
            from folk f join conversations v on v.contact_id = f.contact_id and v.workspace_id = ${ws.id} join contacts c on c.id = v.contact_id
              left join lateral (select m.created_at, u.name as author from messages m left join users u on u.id = m.author_id where m.conversation_id = v.id and m.direction = 'out' and m.sender in ('agent','ai') and m.status not in ('failed','canceled') order by m.seq desc limit 1) r on true
            where f.contact_id <> ${conv.contact_id} and ${seesChat(ctx)} order by v.contact_id, (v.status = 'open' and v.waiting_since is not null) desc, v.last_message_at desc) x
          where waiting is not null or said > now() - interval '3 days' order by waiting nulls last, said desc limit 4`,
      ]);
      open = { conv, clock: sameTime(contact.zone, ws.timezone) ? null : { zone: contact.zone, guess: contact.guess }, contact: cloak(ctx, [contact])[0], messages, events, others, kin, deals, bookings, later, more, newer, mark, reason: why[0]?.reason ?? null, repeats: [...repeats] };
    }
  }
  return <InboxView reasons={ws.reasons} desk={!!(await currentDesk())} canBook={!ws.hidden.includes("bookings")} canRemind={!ws.hidden.includes("pipeline")} admin={can(role, "admin")} missing={!!p.c && !open} rows={cloak(ctx, rows.slice(0, size))} size={size} moreRows={rows.length > size} open={open} paused={!tries} filter={f} q={q} team={team} groups={groups} numbers={numbers} tools={tools} me={user.id} templates={templates} quick={quick} simulator={ws.wa_mode === "simulator"} aiGlobal={ws.ai_enabled} currency={ws.currency} />;
}
