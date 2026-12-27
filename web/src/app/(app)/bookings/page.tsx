import Link from "@/components/link";
import { Empty, Page } from "@/components/bits";
import { cloak, seesContact } from "@/lib/access";
import { requireModule } from "@/lib/auth";
import { needsCall } from "@/lib/bookings";
import { sql } from "@/lib/db";
import { Bookings, Narrow, type BookingRow } from "./view";
export const metadata = { title: "Bookings" };
const VIEWS = [["todo", "To do"], ["visits", "Visits"], ["orders", "Orders"]] as const;
export default async function P({ searchParams }: { searchParams: Promise<{ v?: string; mine?: string; who?: string; day?: string; n?: string }> }) {
  const ctx = await requireModule("bookings"), { ws, user } = ctx, p = await searchParams, v = VIEWS.some(([k]) => k === p.v) ? p.v! : "todo";
  const who = v === "orders" ? "" : p.mine === "1" ? user.id : p.who === "none" || /^[0-9a-f-]{36}$/.test(p.who ?? "") ? p.who! : "", day = v === "visits" && /^\d{4}-\d{2}-\d{2}$/.test(p.day ?? "") && !Number.isNaN(Date.parse(p.day!)) ? p.day! : "", size = Math.min(1000, Math.max(200, Number(p.n) || 200));
  const from = sql`from bookings b join contacts c on c.id = b.contact_id left join messages m on m.id = b.ask_message_id left join users u on u.id = b.user_id where b.workspace_id = ${ws.id} and (b.user_id = ${user.id} or ${seesContact(ctx)}) ${who === "none" ? sql`and b.user_id is null and b.kind = 'visit'` : who ? sql`and b.user_id = ${who}` : sql``}`;
  const [found, [{ n }], team] = await Promise.all([
    sql<BookingRow[]>`select b.id, b.kind, b.title, b.detail, b.at, b.value, b.status, b.stop, b.tell, b.calls, b.asked_at, b.ask_at, b.conversation_id, b.user_id, b.kind = 'visit' and ${ws.goes_out} and b.on_way_at is null and b.status in ('waiting','confirmed') and b.at between now() - interval '3 hours' and now() + interval '4 hours' as leaving, coalesce(b.problem, case when m.status = 'failed' then 'WhatsApp could not deliver the question' end) as problem, c.name, c.username, c.wa_id, u.name as with,
        (b.at at time zone ${ws.timezone})::date::text as day, case (b.at at time zone ${ws.timezone})::date - (now() at time zone ${ws.timezone})::date when 0 then 'Today' when 1 then 'Tomorrow' when -1 then 'Yesterday' end as near, b.at < now() as past
      ${from} and ${v === "todo" ? needsCall(sql) : v === "visits" ? sql`b.kind = 'visit' and b.status <> 'cancelled' and ${day ? sql`(b.at at time zone ${ws.timezone})::date = ${day}::date` : sql`(b.at at time zone ${ws.timezone}) >= date_trunc('day', now() at time zone ${ws.timezone})`}` : sql`b.kind = 'order' and b.created_at > now() - interval '60 days'`}
      order by ${v === "visits" ? sql`b.at` : v === "orders" ? sql`b.created_at desc` : sql`b.stop desc, (b.status = 'change') desc, b.at nulls last, b.created_at`}, b.id limit ${size + 1}`,
    sql`select count(*)::int as n ${from} and ${needsCall(sql)}`,
    sql<{ id: string; name: string }[]>`select u.id, u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} order by u.name`,
  ]), rows = found.slice(0, size);
  const href = (o: { v?: string; n?: number }) => `/bookings?${new URLSearchParams({ v: o.v ?? v, ...(who && { who }), ...(day && !o.v && { day }), ...(o.n && { n: String(o.n) }) })}`;
  return <Page title="Bookings" intro="Customers confirm visits and orders with one tap. Anyone who doesn't answer comes to you." >
    <nav aria-label="Bookings" className="mb-6 flex gap-1 border-b border-line">{VIEWS.map(([k, l]) => <Link key={k} href={href({ v: k })} aria-current={v === k ? "page" : undefined} className={`-mb-px flex min-h-11 items-center gap-2 border-b-2 px-3 ${v === k ? "border-brand font-semibold" : "border-transparent text-muted hover:text-ink"}`}>{l}{k === "todo" && n > 0 && <span className="tag">{n}</span>}</Link>)}</nav>
    {v !== "orders" && <Narrow view={v} who={who} day={day} me={user.id} team={[...team]} />}
    {rows.length ? <Bookings team={[...team]} rows={cloak(ctx, rows)} view={v} currency={ws.currency} /> : who || day ? <Empty title="Nothing here">{day ? "No visits for that day and person." : "Nothing for that person right now."}</Empty> : <Empty title={v === "todo" ? "Nobody to call" : v === "visits" ? "No visits coming up" : "No orders yet"}>{v === "todo" ? "People who don't confirm, ask for a change, or can't be reached show up here." : v === "visits" ? "Open a chat and choose Book." : "Open a chat and choose Book, or connect your shop in Settings, Bookings."}</Empty>}
    {found.length > size && <p className="mt-6 text-center">{size < 1000 ? <Link className="btn" scroll={false} href={href({ n: size + 200 })}>Show 200 more</Link> : <span className="hint">Showing the first 1,000. Choose a day or a person to find others.</span>}</p>}
  </Page>;
}
