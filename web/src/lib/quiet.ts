import type { Db } from "./db";
/** When a person last did something about a deal: the customer wrote, someone on the team wrote, or the deal was worked on. Automatic messages don't count. Expects deals as d. */
export const lastTouch = (db: Db) => db`greatest(d.moved_at, d.worked_at, (select max(q.touched_at) from (select d.contact_id as id union all select contact_id from deal_people where deal_id = d.id) who join conversations q on q.contact_id = who.id))`;
export const quietDays = (db: Db) => db`floor(extract(epoch from now() - ${lastTouch(db)}) / 86400)::int`;
export const QUIET = 7;

export interface StuckBy { id: string | null; name: string; n: number; value: number }
/** Open deals that nothing will happen to by itself, per owner, most first. */
export const stuckBy = (db: Db, wsId: string, tz: string) => db<StuckBy[]>`select owner_id as id, coalesce(owner, 'No owner') as name, count(*)::int as n, sum(value)::float8 as value from (select d.owner_id, o.name as owner, d.value, d.follow_up_on as due, ${quietDays(db)} as quiet
  from deals d join stages s on s.id = d.stage_id left join users o on o.id = d.owner_id where d.workspace_id = ${wsId} and s.kind = 'open') d
  where due < (now() at time zone ${tz})::date or (due is null and quiet >= ${QUIET}) group by 1, 2 order by 3 desc, 2`;
