import type { Db } from "./db";
interface Numbers { customers: number; fresh: number; answered: number; in_time: number; median: number | null; ai: number; covered: number; won: number; value: number; lost: number }
export interface Report { now: Numbers; before: Numbers; reasons: { reason: string; n: number }[]; people: { name: string; answered: number; won: number }[] }

/** One month of results in the brand's own time zone, next to the month before. */
export async function buildReport(db: Db, wsId: string, tz: string, month: string): Promise<Report> {
  const edge = (back: number) => db`((${month}::date - ${back}::int * interval '1 month') at time zone ${tz})`;
  const one = async (back: number): Promise<Numbers> => {
    const a = edge(back), z = edge(back - 1);
    const [r] = await db`select m.*, w.*, d.* from
      (select count(distinct v.contact_id)::int as customers, count(distinct v.contact_id) filter (where c.created_at >= ${a} and c.created_at < ${z})::int as fresh from messages m join conversations v on v.id = m.conversation_id join contacts c on c.id = v.contact_id
        where m.workspace_id = ${wsId} and m.direction = 'in' and m.created_at >= ${a} and m.created_at < ${z}) m,
      (select count(*)::int as answered, count(*) filter (where met)::int as in_time, percentile_cont(0.5) within group (order by work_secs) filter (where sender <> 'closed')::float8 as median, count(*) filter (where sender = 'ai')::int as ai,
        count(*) filter (where owner_id is not null and answered_by is not null and answered_by <> owner_id)::int as covered from waits where workspace_id = ${wsId} and not holding and answered_at >= ${a} and answered_at < ${z}) w,
      (select count(*) filter (where won_at >= ${a} and won_at < ${z})::int as won, coalesce(sum(value) filter (where won_at >= ${a} and won_at < ${z}), 0)::float8 as value, count(*) filter (where lost_at >= ${a} and lost_at < ${z})::int as lost from deals where workspace_id = ${wsId}) d`;
    return { ...r } as Numbers;
  };
  const a = edge(0), z = edge(-1);
  const [now, before, reasons, people] = await Promise.all([one(0), one(1),
    db<{ reason: string; n: number }[]>`select coalesce(lost_reason, 'No reason given') as reason, count(*)::int as n from deals where workspace_id = ${wsId} and lost_at >= ${a} and lost_at < ${z} group by 1 order by 2 desc, 1 limit 5`,
    db<{ name: string; answered: number; won: number }[]>`select * from (select u.name, (select count(*)::int from waits where workspace_id = ${wsId} and answered_by = u.id and not holding and answered_at >= ${a} and answered_at < ${z}) as answered,
      (select count(*)::int from deals where workspace_id = ${wsId} and won_by = u.id and won_at >= ${a} and won_at < ${z}) as won from memberships m join users u on u.id = m.user_id where m.workspace_id = ${wsId}
      union all select 'Not in the team now', (select count(*)::int from waits where workspace_id = ${wsId} and answered_by not in (select user_id from memberships where workspace_id = ${wsId}) and not holding and answered_at >= ${a} and answered_at < ${z}),
      (select count(*)::int from deals where workspace_id = ${wsId} and won_by not in (select user_id from memberships where workspace_id = ${wsId}) and won_at >= ${a} and won_at < ${z})) p where answered + won > 0 order by name = 'Not in the team now', answered desc, name`]);
  return { now, before, reasons: reasons.map((r) => ({ ...r })), people: people.map((p) => ({ ...p })) };
}
export const monthName = (m: string) => new Date(m + "T00:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
export const shiftMonth = (m: string, by: number) => { const d = new Date(m + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 10); };
