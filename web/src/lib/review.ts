import type { Viewer } from "./access";
import { sql, type Db } from "./db";

/** Someone's own week is always open to them. Otherwise only an admin, or a lead of a group they're in. */
export async function mayReview(c: Viewer, userId: string, db: Db = sql) {
  const [m] = await db`select 1 from memberships where workspace_id = ${c.ws.id} and user_id = ${userId}`;
  if (!m) return false;
  if (userId === c.user.id || c.role !== "agent") return true;
  return (await db`select 1 from team_members where workspace_id = ${c.ws.id} and user_id = ${userId} and team_id = any(${c.leads}::uuid[]) limit 1`).length > 0;
}
export interface Week { answered: number; /** Answers that say something about this person's own speed. */ own: number; met: number; median: number | null; missed: number; closed: number; won: number; lost: number }
export interface Point { id: string; kind: "late" | "missed" | "closed" | "lost" | "won"; at: Date; detail: string | null; name: string; username: string | null; wa_id: string | null; seq: string | null }

/** One person's week, Monday to Sunday in the business's time zone. ago = 0 for this week. teams = only these groups' chats. */
export async function reviewWeek(db: Db, wsId: string, tz: string, userId: string, ago: number, teams: string[] | null) {
  const span = (n: number) => [db`((date_trunc('week', now() at time zone ${tz}) - ${n} * interval '7 days') at time zone ${tz})`, db`((date_trunc('week', now() at time zone ${tz}) - ${n - 1} * interval '7 days') at time zone ${tz})`];
  const within = (col: ReturnType<Db>, n: number) => { const [a, b] = span(n); return db`${col} >= ${a} and ${col} < ${b}`; };
  const own = (col: ReturnType<Db>) => (teams ? db`and ${col} = any(${teams}::uuid[])` : db``);
  // A deal belongs to a group through the customer's chats.
  const ownDeal = teams ? db`and exists (select 1 from conversations v where v.contact_id = d.contact_id and v.team_id = any(${teams}::uuid[]))` : db``;
  const week = async (n: number) => {
    const [[w], [c], [d]] = await Promise.all([
      db`select count(*) filter (where answered_by = ${userId})::int as answered, count(own_met) filter (where answered_by = ${userId})::int as own, count(*) filter (where answered_by = ${userId} and own_met)::int as met, count(*) filter (where ${userId} = any(missed_by))::int as missed, percentile_cont(0.5) within group (order by own_secs) filter (where answered_by = ${userId}) as median
        from waits where workspace_id = ${wsId} and not holding and ${within(db`answered_at`, n)} ${own(db`team_id`)}`,
      db`select count(*)::int as closed from conversation_events e join conversations v on v.id = e.conversation_id where e.workspace_id = ${wsId} and e.kind = 'closed_waiting' and e.by_user = ${userId} and ${within(db`e.at`, n)} ${own(db`v.team_id`)}`,
      db`select count(*) filter (where won_by = ${userId} and ${within(db`won_at`, n)})::int as won, count(*) filter (where owner_id = ${userId} and ${within(db`lost_at`, n)})::int as lost from deals d where workspace_id = ${wsId} ${ownDeal}`,
    ]);
    return { ...w, ...c, ...d } as Week;
  };
  // The message to open the chat at: the last one written by that moment.
  const points = db<Point[]>`with p as (
      select w.conversation_id, case when w.answered_by = ${userId} then 'late' else 'missed' end as kind, w.waiting_since + interval '1 second' as at, coalesce(w.own_secs, w.work_secs)::text as detail from waits w where w.workspace_id = ${wsId} and not w.holding and w.sender <> 'closed' and ((w.answered_by = ${userId} and not w.own_met) or (not w.met and w.answered_by is distinct from ${userId} and ${userId} = any(w.missed_by))) and ${within(db`w.answered_at`, ago)}
      union all select e.conversation_id, 'closed', e.at, null from conversation_events e where e.workspace_id = ${wsId} and e.kind = 'closed_waiting' and e.by_user = ${userId} and ${within(db`e.at`, ago)}
      union all select v.id, case when d.won_at is null then 'lost' else 'won' end, coalesce(d.won_at, d.lost_at), case when d.won_at is null then coalesce(d.lost_reason, '') else d.title end from deals d
        join lateral (select id from conversations v where v.contact_id = d.contact_id ${own(db`v.team_id`)} order by last_message_at desc nulls last limit 1) v on true
        where d.workspace_id = ${wsId} and ((d.won_by = ${userId} and ${within(db`d.won_at`, ago)}) or (d.owner_id = ${userId} and ${within(db`d.lost_at`, ago)})))
    select * from (select distinct on (p.conversation_id, p.kind = 'won') v.id, p.kind, p.at, p.detail, c.name, c.username, c.wa_id, (select m.seq::text from messages m where m.conversation_id = v.id and m.created_at <= p.at order by m.seq desc limit 1) as seq
      from p join conversations v on v.id = p.conversation_id join contacts c on c.id = v.contact_id where true ${own(db`v.team_id`)}
      order by p.conversation_id, p.kind = 'won', case p.kind when 'lost' then 1 when 'closed' then 2 when 'late' then 3 else 4 end, p.at desc) x order by case kind when 'lost' then 1 when 'closed' then 2 when 'late' then 3 when 'missed' then 4 else 5 end, at desc limit 200`;
  const [now, before, list, [range]] = await Promise.all([week(ago), week(ago + 1), points, db<{ from: string; to: string }[]>`select ((${span(ago)[0]}) at time zone ${tz})::date::text as from, (((${span(ago)[1]}) at time zone ${tz})::date - 1)::text as to`]);
  return { now, before, talk: list.filter((p) => p.kind !== "won").slice(0, 10), well: list.filter((p) => p.kind === "won").slice(0, 5), range };
}
