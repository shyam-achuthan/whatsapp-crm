import { redirect } from "next/navigation";
import { cloak, mayTry, record, seesChat, seesDeal } from "@/lib/access";
import { can, requireModule } from "@/lib/auth";
import { slowly, sql } from "@/lib/db";
import { readView, viewUrl } from "@/lib/period";
import { dealsIn, inStage, orderOf, personOf, todayIn } from "@/lib/pipeline";
import { QUIET, quietDays } from "@/lib/quiet";
import { Board, type Deal, type Stage } from "./view";
import { toCollect } from "@/lib/due";
export const metadata = { title: "Pipeline" };
/** A long stage shows what was just added, and what has been left the longest. */
const PER_STAGE = 60, NEWEST = 20, PER_PAGE = 50;
export default async function Pipeline({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireModule("pipeline"), { ws, user, role } = ctx;
  const p = await searchParams, v = readView(p, todayIn(ws.timezone)), d = typeof p.d === "string" ? p.d : undefined, { who, q } = v, tries = !q || (await mayTry(ctx, q)), table = v.view === "table";
  if (q) await record(ctx, "searched", { detail: q, within: 30 });
  const person = personOf(v, user.id), renewals = who === "renewals", scope = dealsIn(ctx, v, tries);
  // A link to one deal always opens it, however old it is and whoever the board is showing.
  const shown = sql`(${scope} or (d.id::text = ${d ?? ""} and d.workspace_id = ${ws.id} and ${seesDeal(ctx)}))`;
  const day = (at: ReturnType<typeof sql>) => sql`(${at} at time zone ${ws.timezone})::date::text`;
  // The table takes one page. The board takes the newest and the longest left of every stage. A deal opened by a link comes along, but isn't listed unless it belongs.
  const picked = table ? sql`(select d.*, s.kind, ${d ? scope : sql`true`} and ${inStage(v)} as hit, row_number() over (partition by ${d ? scope : sql`true`} and ${inStage(v)} order by ${orderOf(v)}) as place from deals d join stages s on s.id = d.stage_id join contacts c on c.id = d.contact_id where (${scope} and ${inStage(v)}) or (d.id::text = ${d ?? ""} and d.workspace_id = ${ws.id} and ${seesDeal(ctx)}))`
    : sql`(select d.*, s.kind, true as hit, 0 as place, row_number() over (partition by d.stage_id order by d.moved_at desc) as rn, row_number() over (partition by d.stage_id order by case when s.kind = 'open' then d.follow_up_on end nulls last, d.moved_at) as old from deals d join stages s on s.id = d.stage_id join contacts c on c.id = d.contact_id where ${shown})`;
  const few = table ? sql`(d.hit and d.place > ${(v.page - 1) * PER_PAGE} and d.place <= ${v.page * PER_PAGE})` : sql`d.rn <= ${NEWEST} or (d.kind = 'open' and d.old <= ${PER_STAGE - NEWEST}) or (d.kind <> 'open' and d.rn <= ${PER_STAGE})`;
  const [stages, deals, people, [month], [{ stuck }], [sums]] = await Promise.all([
    sql<Stage[]>`select s.id, s.name, s.kind, count(d.id)::int as n, coalesce(sum(d.value), 0) as total from stages s left join (select d.* from deals d join stages s on s.id = d.stage_id join contacts c on c.id = d.contact_id where ${scope}) d on d.stage_id = s.id where s.workspace_id = ${ws.id} group by s.id order by s.position`,
    sql<Deal[]>`select d.hit, ${day(sql`d.created_at`)} as added, ${day(sql`coalesce(d.won_at, d.lost_at)`)} as closed, d.id, d.title, d.value, d.stage_id, d.owner_id, d.won_by, d.won_at, d.lost_reason, d.follow_up_on::text as follow_up_on, d.follow_up_note, d.renew_on::text as renew_on, case when d.kind = 'open' then (select (now() at time zone ${ws.timezone})::date - (max(x.won_at) at time zone ${ws.timezone})::date from deals x where x.contact_id = d.contact_id and x.id <> d.id) end as since_won, d.balance_due_on::text as balance_due_on, d.balance_due_on < (now() at time zone ${ws.timezone})::date as owing_late, ${toCollect(sql, sql`(now() at time zone ${ws.timezone})::date`)} as ask, (select count(*)::int from deal_people where deal_id = d.id) + (select count(*)::int from deal_events where deal_id = d.id) as folk, coalesce((select json_agg(json_build_object('on', due_on, 'amount', amount) order by due_on, id) from dues where deal_id = d.id), '[]') as plan, coalesce((select sum(amount) from payments where deal_id = d.id), 0) as received, d.kind, c.name, c.wa_id, c.username, v.id as conversation_id, o.name as owner, w.name as winner,
        array(select user_id from deal_helpers where deal_id = d.id order by 1) as helpers, array(select split_part(u.name, ' ', 1) from deal_helpers h join users u on u.id = h.user_id where h.deal_id = d.id order by u.name) as helper_names,
        d.follow_up_on < (now() at time zone ${ws.timezone})::date as late, d.follow_up_on = (now() at time zone ${ws.timezone})::date as today, ${quietDays(sql)} as quiet_days
      from ${picked} d
      join contacts c on c.id = d.contact_id left join users o on o.id = d.owner_id left join users w on w.id = d.won_by
      left join lateral (select id, last_message_at from conversations v where contact_id = c.id and ${seesChat(ctx)} order by last_message_at desc limit 1) v on true
      where ${few} or d.id::text = ${d ?? ""} order by d.place, ${renewals ? sql`d.renew_on,` : sql``} d.follow_up_on nulls last, d.moved_at desc`,
    sql<{ id: string; name: string }[]>`select u.id, u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} order by u.name`,
    sql`select count(*) filter (where won_at is not null)::int as won, count(*) filter (where lost_at is not null)::int as lost, coalesce(sum(value) filter (where won_at is not null), 0) as value from deals d join contacts c on c.id = d.contact_id
      where ${seesDeal(ctx)} and d.workspace_id = ${ws.id} and coalesce(won_at, lost_at) >= date_trunc('month', now() at time zone ${ws.timezone}) at time zone ${ws.timezone} ${person ? sql`and coalesce(d.won_by, d.owner_id) = ${person}` : sql``}`,
    q ? [{ stuck: 0 }] : slowly(`stuck:${ws.id}:${user.id}:${viewUrl({ ...v, stage: "", sort: "added", down: true })}:${v.span?.from}`, () => sql`select count(*)::int as stuck from deals d join stages s on s.id = d.stage_id join contacts c on c.id = d.contact_id where ${scope} and s.kind = 'open' and (d.follow_up_on < (now() at time zone ${ws.timezone})::date or (d.follow_up_on is null and ${quietDays(sql)} >= ${QUIET}))`),
    table ? sql`select count(*)::int as n, coalesce(sum(d.value), 0) as value, coalesce(sum((select sum(amount) from payments where deal_id = d.id)), 0) as received from deals d join stages s on s.id = d.stage_id join contacts c on c.id = d.contact_id where ${scope} and ${inStage(v)}` : [{ n: 0, value: 0, received: 0 }],
  ]);
  const pages = Math.max(1, Math.ceil(sums.n / PER_PAGE));
  if (table && v.page > pages) redirect(viewUrl(v, { page: pages }));
  const { span, ...view } = v;
  return <Board v={view} span={span} sums={{ n: sums.n, value: String(sums.value), received: String(sums.received), pages, per: PER_PAGE }} stages={stages} deals={cloak(ctx, deals)} people={people} currency={ws.currency} focus={d} paused={!tries} me={user.id} admin={can(role, "admin")} month={month as any} stuck={stuck} />;
}
