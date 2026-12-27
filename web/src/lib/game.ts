import { sql, type Db } from "./db";

export interface Rules { enabled: boolean; win: number; assist: number; rescue: number; cover: number; reply: number; team_goal: number | null; prize: string; open_ranks: boolean }
export interface Standing { id: string; name: string; rank: number; points: number; wins: number; helped: number; rescues: number; covers: number; replies: number; median: number | null; awards: string[] }
export const REPLY_CAP = 30;
const MIN_REPLIES = 20;

/**
 * Points for one month, worked out from what's on record, so reopening a deal takes its points away.
 * Limits that keep it fair: a win needs a customer who actually wrote in, and counts once per customer per day;
 * covering counts once per chat per day, and only when the chat was passed to them, not when they helped themselves to it; ordinary replies are capped daily.
 */
export async function standings(db: Db, wsId: string, tz: string, month: string, rules: Rules): Promise<Standing[]> {
  const rows = await db<Omit<Standing, "rank" | "points" | "awards">[]>`
    with b as (select ${month}::date::timestamp at time zone ${tz} as a, (${month}::date + interval '1 month') at time zone ${tz} as z),
    w as (select distinct on (contact_id, day) id, won_by from (select d.id, d.won_by, d.contact_id, d.won_at, (d.won_at at time zone ${tz})::date as day from deals d, b
        where d.workspace_id = ${wsId} and d.won_at >= b.a and d.won_at < b.z and exists (select 1 from conversations v join messages m on m.conversation_id = v.id where v.contact_id = d.contact_id and m.direction = 'in' and m.created_at <= d.won_at)) q
      order by contact_id, day, won_at),
    x as (select distinct on (id, conversation_id, day) id, day, kind from (
        select answered_by as id, conversation_id, (answered_at at time zone ${tz})::date as day, case when cardinality(missed_by) > 0 and not answered_by = any(missed_by) then 1 when own_met and owner_id <> answered_by and (select e.by_user is distinct from waits.answered_by and e.to_user = waits.answered_by from conversation_events e where e.conversation_id = waits.conversation_id and e.to_user is not null and (e.kind <> 'left' or e.to_user = waits.answered_by) and e.at <= waits.answered_at order by e.id desc limit 1) then 2 when own_met then 3 end as kind from waits, b
        where workspace_id = ${wsId} and answered_by is not null and sender <> 'call' and not holding and answered_at >= b.a and answered_at < b.z) k where kind is not null
      order by id, conversation_id, day, kind),
    r as (select id, sum(least(n, ${REPLY_CAP}))::int as n from (select id, day, count(*) as n from x where kind = 3 group by 1, 2) q group by id)
    select u.id, u.name, (select count(*)::int from w where won_by = u.id) as wins, (select count(*)::int from w join deal_helpers h on h.deal_id = w.id where h.user_id = u.id) as helped,
      (select count(*)::int from x where x.id = u.id and kind = 1) as rescues, (select count(*)::int from x where x.id = u.id and kind = 2) as covers, coalesce((select n from r where r.id = u.id), 0) as replies,
      (select case when count(own_secs) >= ${MIN_REPLIES} then percentile_cont(0.5) within group (order by own_secs) end from waits, b where workspace_id = ${wsId} and answered_by = u.id and sender <> 'call' and not holding and answered_at >= b.a and answered_at < b.z) as median
    from memberships m join users u on u.id = m.user_id where m.workspace_id = ${wsId}`;
  const all = rows.map((r) => ({ ...r, points: r.wins * rules.win + r.helped * rules.assist + r.rescues * rules.rescue + r.covers * rules.cover + r.replies * rules.reply, rank: 0, awards: [] as string[] }))
    .sort((a, b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name));
  all.forEach((s) => { s.rank = 1 + all.filter((o) => o.points > s.points).length; });
  const award = (title: string, score: (s: Standing) => number) => { const best = Math.max(0, ...all.map(score)); if (best > 0) for (const s of all) if (score(s) === best) s.awards.push(title); };
  award("Top closer", (s) => s.wins);
  award("Best teammate", (s) => s.helped + s.rescues + s.covers);
  award("Fastest replies", (s) => (s.median === null ? 0 : 1 / (1 + Number(s.median))));
  return all;
}
export const thisMonth = (tz: string, at = new Date()) => `${new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit" }).format(at).slice(0, 7)}-01`;
export const rulesOf = async (db: Db, wsId: string) => (await db<Rules[]>`select * from games where workspace_id = ${wsId}`)[0] ?? { enabled: false, win: 0, assist: 0, rescue: 0, cover: 0, reply: 0, team_goal: null, prize: "", open_ranks: true };

/** Freezes finished months, so later edits can't rewrite who won. */
export async function closeMonths() {
  const due = await sql`select g.workspace_id as id, w.timezone, (g.closed_month + interval '1 month')::date::text as month from games g join workspaces w on w.id = g.workspace_id
    where (g.closed_month + interval '2 months') at time zone w.timezone <= now()`;
  for (const d of due) await sql.begin(async (tx) => {
    const [g] = await tx<(Rules & { m: string })[]>`select *, closed_month::text as m from games where workspace_id = ${d.id} for update`;
    if (g.m >= d.month) return;
    if (g.enabled) for (const s of (await standings(tx, d.id, d.timezone, d.month, g)).filter((x) => x.points > 0))
      await tx`insert into month_results (workspace_id, month, user_id, name, rank, points, wins, helped, rescues, covers, replies, awards) values (${d.id}, ${d.month}, ${s.id}, ${s.name}, ${s.rank}, ${s.points}, ${s.wins}, ${s.helped}, ${s.rescues}, ${s.covers}, ${s.replies}, ${s.awards}) on conflict do nothing`;
    await tx`update games set closed_month = ${d.month} where workspace_id = ${d.id}`;
  });
}
