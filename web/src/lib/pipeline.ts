import { cloak, matchesNumber, seesDeal, type Viewer } from "./access";
import { sql, type Db } from "./db";
import { balance } from "./due";
import type { DealView, Sort, Span } from "./period";

type Asked = DealView & { span: Span | null };
type Who = Viewer & { ws: { timezone: string } };
export const todayIn = (tz: string, at = new Date()) => at.toLocaleDateString("en-CA", { timeZone: tz });
export const personOf = (v: Pick<DealView, "who">, me: string) => (v.who === "mine" ? me : /^[0-9a-f-]{36}$/.test(v.who) ? v.who : null);
/** Whole days in the business's time zone. Expects deals as d. */
export function inSpan(v: Pick<Asked, "by" | "span" | "who">, tz: string, db: Db = sql) {
  const s = v.span; if (!s) return db`true`;
  if (v.by === "due") { const on = v.who === "renewals" ? db`d.renew_on` : db`d.follow_up_on`; return db`(${on} is not null ${s.from ? db`and ${on} >= ${s.from}::date` : db``} ${s.to ? db`and ${on} <= ${s.to}::date` : db``})`; }
  const at = v.by === "closed" ? db`coalesce(d.won_at, d.lost_at)` : db`d.created_at`;
  return db`(${at} is not null ${s.from ? db`and ${at} >= ${s.from}::date::timestamp at time zone ${tz}` : db``} ${s.to ? db`and ${at} < (${s.to}::date + 1)::timestamp at time zone ${tz}` : db``})`;
}
/** The deals a view is about: the board, the table and the export all choose them here. Expects deals as d, their stage as s and their contact as c. */
export function dealsIn(ctx: Who, v: Asked, tries: boolean, db: Db = sql) {
  const { ws, user } = ctx, like = `%${v.q.replace(/[\\%_]/g, "\\$&")}%`, person = personOf(v, user.id), number = matchesNumber(ctx, tries ? v.q : "", db);
  const base = db`d.workspace_id = ${ws.id} and ${seesDeal(ctx, db)} and ${inSpan(v, ws.timezone, db)}`;
  if (v.q) return db`${base} and (d.title ilike ${like} or c.name ilike ${like} or c.company ilike ${like} or d.ref ilike ${like} or ${number}
    or exists (select 1 from deal_people p join contacts c on c.id = p.contact_id where p.deal_id = d.id and (c.name ilike ${like} or c.company ilike ${like} or ${number})))`;
  if (v.who === "renewals") return db`${base} and d.renew_on is not null`;
  // Finished deals leave the board after 90 days so it stays usable. The table has pages, and chosen dates say how far back to go.
  const recent = v.view === "table" || v.span ? db`` : db`and (s.kind = 'open' or d.moved_at > now() - interval '90 days' or (d.balance_due_on is not null and s.kind = 'won' and ${balance(db)} > 0) or (s.kind = 'won' and d.follow_up_on is not null))`;
  return db`${base} ${recent} ${person ? db`and (d.owner_id = ${person} or d.won_by = ${person} or exists (select 1 from deal_helpers h where h.deal_id = d.id and h.user_id = ${person}))` : v.who === "none" ? db`and d.owner_id is null and d.won_by is null` : db``}`;
}
export const inStage = (v: Pick<DealView, "stage">, db: Db = sql) => (v.stage ? db`d.stage_id = ${v.stage}` : db`true`);
const paid = (db: Db): ReturnType<Db> => db`coalesce((select sum(amount) from payments where deal_id = d.id), 0)`;
/** Expects deals as d and their stage as s. */
export function orderOf(v: Pick<DealView, "sort" | "down" | "who">, db: Db = sql) {
  const by: Record<Sort, () => ReturnType<Db>> = { title: () => db`lower(d.title)`, stage: () => db`s.position`, value: () => db`d.value`, owner: () => db`(select lower(name) from users where id = d.owner_id)`, winner: () => db`(select lower(name) from users where id = d.won_by)`, received: () => paid(db), added: () => db`d.created_at`, due: () => (v.who === "renewals" ? db`d.renew_on` : db`d.follow_up_on`), closed: () => db`coalesce(d.won_at, d.lost_at)` };
  return db`${by[v.sort]()} ${v.down ? db`desc` : db`asc`} nulls last, d.created_at desc, d.id`;
}
/** Every deal in the table, on all its pages and in the same order. */
export async function exportDeals(ctx: Who, v: Asked, tries: boolean, db: Db = sql) {
  const tz = ctx.ws.timezone, day = (at: ReturnType<Db>) => db`to_char(${at} at time zone ${tz}, 'YYYY-MM-DD')`;
  const rows = await db<Record<string, unknown>[]>`select d.title as "Deal", c.name as "Customer", c.wa_id, c.company as "Company", s.name as "Stage", initcap(s.kind) as "Status", d.value::float8 as "Value", ${paid(db)}::float8 as "Received", case when s.kind = 'won' or (s.kind = 'open' and (d.balance_due_on is not null or ${paid(db)} <> 0)) then greatest(${balance(db)}, 0)::float8 end as "Still to collect", d.balance_due_on::text as "Collect by",
      o.name as "Owner", w.name as "Won by", (select string_agg(u.name, '; ' order by u.name) from deal_helpers h join users u on u.id = h.user_id where h.deal_id = d.id) as "Helped by", d.source as "Source", ${day(db`d.created_at`)} as "Added", ${day(db`d.won_at`)} as "Won on", ${day(db`d.lost_at`)} as "Lost on", d.lost_reason as "Lost reason", d.follow_up_on::text as "Follow-up", d.follow_up_note as "Follow-up note", d.renew_on::text as "Next date", d.id as "Deal ID"
    from deals d join stages s on s.id = d.stage_id join contacts c on c.id = d.contact_id left join users o on o.id = d.owner_id left join users w on w.id = d.won_by where ${dealsIn(ctx, v, tries, db)} and ${inStage(v, db)} order by ${orderOf(v, db)}`;
  const names = rows.columns.map((x) => x.name);
  return { columns: names.map((n) => (n === "wa_id" ? "Phone" : n)), rows: cloak(ctx, rows).map((r) => names.map((n) => r[n] ?? "")) };
}
