import type { Db } from "./db";
export interface Week { customers: number; answered: number; in_time: number; won: number; value: number; received: number }
/** The last full week, Monday to Sunday in the brand's time zone, next to the one before. */
export async function weeks(db: Db, wsId: string, tz: string, at = new Date()): Promise<{ from: string; to: string; now: Week; before: Week; /** Who won last week's deals. */ wins: { name: string; n: number }[] }> {
  const rows = await db<(Week & { back: number; from: string; to: string })[]>`with w as (select back, (date_trunc('week', ${at}::timestamptz at time zone ${tz}) - back * interval '7 days') as d from generate_series(1, 2) back), r as (select back, d::date as day, d at time zone ${tz} as a, (d + interval '7 days') at time zone ${tz} as z from w)
    select r.back, r.day::text as from, (r.day + 6)::text as to,
      (select count(distinct v.contact_id)::int from messages m join conversations v on v.id = m.conversation_id where m.workspace_id = ${wsId} and m.direction = 'in' and m.created_at >= r.a and m.created_at < r.z) as customers,
      (select count(*)::int from waits where workspace_id = ${wsId} and not holding and answered_at >= r.a and answered_at < r.z) as answered,
      (select count(*)::int from waits where workspace_id = ${wsId} and not holding and met and answered_at >= r.a and answered_at < r.z) as in_time,
      (select count(*)::int from deals where workspace_id = ${wsId} and won_at >= r.a and won_at < r.z) as won,
      (select coalesce(sum(value), 0)::float8 from deals where workspace_id = ${wsId} and won_at >= r.a and won_at < r.z) as value,
      (select coalesce(sum(p.amount), 0)::float8 from payments p join deals d on d.id = p.deal_id where d.workspace_id = ${wsId} and p.received_on between r.day and r.day + 6) as received
    from r order by back`;
  const [now, before] = rows;
  const wins = await db<{ name: string; n: number }[]>`select u.name, count(*)::int as n from deals d join users u on u.id = d.won_by where d.workspace_id = ${wsId} and d.won_at >= ${now.from}::date::timestamp at time zone ${tz} and d.won_at < (${now.to}::date + 1)::timestamp at time zone ${tz} group by u.id order by 2 desc, 1 limit 5`;
  return { from: now.from, to: now.to, now, before, wins: wins.map((w) => ({ ...w })) };
}
