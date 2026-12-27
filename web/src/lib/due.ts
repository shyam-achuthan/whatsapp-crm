import { sql, type Db } from "./db";
import { alertUsers } from "./events";
import { stuckBy } from "./quiet";
import { alertAdmins, isAvailable } from "./routing";

/** What is still to be paid. Expects deals aliased as d. */
export const balance = (db: Db) => db`(d.value - coalesce((select sum(amount) from payments where deal_id = d.id), 0))`;
/** What to ask for next: with a payment plan only the part that has come up, otherwise everything still to come. Expects deals as d and the workspace's day. */
export const toCollect = (db: Db, today: ReturnType<Db>) => db`case when (select sum(amount) from dues where deal_id = d.id) > coalesce((select sum(amount) from payments where deal_id = d.id), 0)
  then least(${balance(db)}, (select coalesce(sum(amount), 0) from dues where deal_id = d.id and due_on <= greatest(d.balance_due_on, ${today})) - coalesce((select sum(amount) from payments where deal_id = d.id), 0)) else ${balance(db)} end`;
/** Deals with something to do by today: a follow-up, or money still to come. Expects deals as d, their stage as s and the workspace as w. */
export const isDue = (db: Db) => db`((s.kind <> 'lost' and d.follow_up_on <= (now() at time zone w.timezone)::date) or (s.kind <> 'lost' and d.balance_due_on <= (now() at time zone w.timezone)::date and ${balance(db)} > 0))`;

/** Someone whose deals need a stand-in today: on leave or Away. Their named cover takes them, otherwise the admins. Expects deals as d. */
export const standsIn = (db: Db, userId: string, admin: boolean) => db`exists (select 1 from memberships m where m.workspace_id = d.workspace_id and m.user_id = coalesce(d.owner_id, d.won_by) and m.user_id <> ${userId} and not ${isAvailable(db)}
  and case when ${coverOf(db)} is null then ${admin} else ${coverOf(db)} = ${userId} end)`;
/** The available person named as cover for a leave that is on now. Expects memberships as m. */
const coverOf = (db: Db) => db`(select a.cover_id from absences a join memberships k on k.workspace_id = a.workspace_id and k.user_id = a.cover_id where a.workspace_id = m.workspace_id and a.user_id = m.user_id and now() between a.starts_at and a.ends_at
  and k.available and not exists (select 1 from absences b where b.workspace_id = k.workspace_id and b.user_id = k.user_id and now() between b.starts_at and b.ends_at) order by a.starts_at limit 1)`;

/** One alert a day from 9:00, or whenever their own hours have them at work, to the person who has to do it. Nothing goes to the customer. */
export async function sweepDue() {
  const who = await sql<{ workspace_id: string; user_id: string; n: number }[]>`select m.workspace_id, m.user_id, count(*)::int as n from memberships m join workspaces w on w.id = m.workspace_id
      join deals d on d.workspace_id = m.workspace_id and coalesce(d.owner_id, d.won_by) = m.user_id join stages s on s.id = d.stage_id
    where w.active and not 'pipeline' = any(w.hidden) and ${isAvailable(sql)} and m.due_told is distinct from (now() at time zone w.timezone)::date and (extract(hour from now() at time zone w.timezone) between 9 and 19 or (m.hours is not null and in_hours(m.hours, w.timezone, now()))) and ${isDue(sql)} group by 1, 2 limit 500`;
  for (const p of who) await sql.begin(async (tx) => {
    const [mine] = await tx`update memberships m set due_told = (now() at time zone w.timezone)::date from workspaces w where w.id = m.workspace_id and m.workspace_id = ${p.workspace_id} and m.user_id = ${p.user_id} and m.due_told is distinct from (now() at time zone w.timezone)::date returning 1`;
    if (mine) await alertUsers(tx, p.workspace_id, undefined, [p.user_id], `${p.n} ${p.n === 1 ? "deal needs" : "deals need"} you today. See your dashboard`);
  });
  // Nobody hears about these otherwise. Someone who is only late to work gets until noon, and someone who was told in an earlier shift, or whose hours start later today, is left alone.
  const gone = await sql<{ workspace_id: string; user_id: string; name: string; cover: string | null; n: number }[]>`select m.workspace_id, m.user_id, u.name, ${coverOf(sql)} as cover, count(*)::int as n from memberships m join users u on u.id = m.user_id join workspaces w on w.id = m.workspace_id
      join deals d on d.workspace_id = m.workspace_id and coalesce(d.owner_id, d.won_by) = m.user_id join stages s on s.id = d.stage_id
    where w.active and not 'pipeline' = any(w.hidden) and not ${isAvailable(sql)} and not (m.hours is not null and (m.due_told = (now() at time zone w.timezone)::date or exists (select 1 from generate_series(now(), ((now() at time zone w.timezone)::date + 1)::timestamp at time zone w.timezone, interval '15 minutes') g where in_hours(m.hours, w.timezone, g))) and not in_hours(m.hours, w.timezone, now()) and not exists (select 1 from absences a where a.workspace_id = m.workspace_id and a.user_id = m.user_id and now() between a.starts_at and a.ends_at)) and m.cover_told is distinct from (now() at time zone w.timezone)::date and ${isDue(sql)}
      and extract(hour from now() at time zone w.timezone) between case when exists (select 1 from absences a where a.workspace_id = m.workspace_id and a.user_id = m.user_id and now() between a.starts_at and a.ends_at) then 9 else 12 end and 19 group by m.workspace_id, m.user_id, u.name limit 500`;
  for (const p of gone) await sql.begin(async (tx) => {
    const [mine] = await tx`update memberships m set cover_told = (now() at time zone w.timezone)::date from workspaces w where w.id = m.workspace_id and m.workspace_id = ${p.workspace_id} and m.user_id = ${p.user_id} and m.cover_told is distinct from (now() at time zone w.timezone)::date returning 1`;
    if (!mine) return;
    const text = `${p.name.split(" ")[0]} is away, and ${p.n} of their deals ${p.n === 1 ? "needs" : "need"} someone today. See your dashboard`;
    if (p.cover) await alertUsers(tx, p.workspace_id, undefined, [p.cover], text); else await alertAdmins(tx, p.workspace_id, text);
  });
}

/** For those who run the business and look once a day. Between 9:00 and noon, once, only for people who asked for it. */
export async function sweepMorning() {
  const who = await sql<{ id: string; timezone: string; hidden: string[]; users: string[] }[]>`update memberships m set morning_told = (now() at time zone w.timezone)::date from workspaces w where w.id = m.workspace_id and w.active and m.morning and m.role <> 'agent'
    and extract(hour from now() at time zone w.timezone) between 9 and 11 and m.morning_told is distinct from (now() at time zone w.timezone)::date returning w.id, w.timezone, w.hidden, array[m.user_id] as users`;
  for (const w of who) await alertUsers(sql, w.id, undefined, w.users, await morning(sql, w));
}
export async function morning(db: Db, w: { id: string; timezone: string; hidden: string[] }) {
  const [[{ n }], [y], stuck] = await Promise.all([
    db`select count(*)::int as n from conversations where workspace_id = ${w.id} and status = 'open' and waiting_since is not null and target_at < now()`,
    db`select count(*)::int as all, count(*) filter (where met)::int as met from waits where workspace_id = ${w.id} and not holding and (answered_at at time zone ${w.timezone})::date = (now() at time zone ${w.timezone})::date - 1`,
    w.hidden.includes("pipeline") ? [] : stuckBy(db, w.id, w.timezone)]);
  const deals = stuck.reduce((a, x) => a + x.n, 0);
  return `Good morning. ${n ? `${n} ${n === 1 ? "customer is" : "customers are"} waiting past the reply target.` : "Nobody is waiting too long."}${deals ? ` ${deals} ${deals === 1 ? "deal needs" : "deals need"} a next step.` : ""}${y.all ? ` Yesterday ${Math.round((y.met / y.all) * 100)}% were answered in time.` : ""}`;
}
