import { cloak, seesChat } from "./access";
import { can, type Ctx } from "./auth";
import { sql } from "./db";
import { balance, isDue, standsIn, toCollect } from "./due";
import { rulesOf, standings, thisMonth } from "./game";
import { isAvailable } from "./routing";

/** What one person needs to start working: who waits for them, what is due today and how they're doing. The dashboard and the phone app both use it. */
export async function loadDesk(ctx: Ctx) {
  const { ws, user } = ctx;
  const [[me], waiting, covered, [stats], numbers] = await Promise.all([
    sql`select m.available, m.hours, (select max(a.ends_at) from absences a where a.workspace_id = m.workspace_id and a.user_id = m.user_id and now() between a.starts_at and a.ends_at) as leave, (select string_agg(t.name, ', ' order by t.name) from team_members x join teams t on t.id = x.team_id where x.user_id = m.user_id and x.workspace_id = m.workspace_id) as groups from memberships m where m.workspace_id = ${ws.id} and m.user_id = ${user.id}`,
    sql`select v.id, v.preview, v.waiting_since, v.target_at, v.promised, v.escalated_at, v.owner_id, c.name, c.username, c.wa_id, n.label, o.name as owner from conversations v join contacts c on c.id = v.contact_id join numbers n on n.id = v.number_id left join users o on o.id = v.owner_id
      where v.workspace_id = ${ws.id} and v.status = 'open' and v.assignee_id = ${user.id} and v.waiting_since is not null order by v.target_at limit 20`,
    sql`select v.id, c.name, c.username, c.wa_id, h.name as handler, v.waiting_since is not null as waiting from conversations v join contacts c on c.id = v.contact_id join users h on h.id = v.assignee_id
      where v.workspace_id = ${ws.id} and v.status = 'open' and v.owner_id = ${user.id} and v.assignee_id <> ${user.id} order by v.last_message_at desc limit 10`,
    sql`select count(*) filter (where answered_by = ${user.id})::int as answered, count(own_met) filter (where answered_by = ${user.id})::int as own, count(*) filter (where answered_by = ${user.id} and own_met)::int as met, count(*) filter (where answered_by = ${user.id} and owner_id is not null and owner_id <> ${user.id})::int as helped,
      count(*) filter (where ${user.id} = any(missed_by))::int as missed, percentile_cont(0.5) within group (order by own_secs) filter (where answered_by = ${user.id}) as median from waits where workspace_id = ${ws.id} and not holding and answered_at > now() - interval '7 days'`,
    sql`select label, display_phone, health from numbers where workspace_id = ${ws.id} and owner_id = ${user.id} and active order by label`,
  ]);
  if (!me) return null;
  const rules = await rulesOf(sql, ws.id);
  const list = rules.enabled ? await standings(sql, ws.id, ws.timezone, thisMonth(ws.timezone), rules) : [];
  const mine = list.find((s) => s.id === user.id), ahead = mine && list.filter((s) => s.points > mine.points).at(-1);
  const loose = sql`(d.owner_id is null and not exists (select 1 from memberships x where x.workspace_id = d.workspace_id and x.user_id = d.won_by))`;
  const follow = await sql`select d.id, d.contact_id, d.title, d.follow_up_note, ${loose} as loose, (select name from users where id = coalesce(d.owner_id, d.won_by) and id <> ${user.id}) as whose, s.kind <> 'lost' and d.follow_up_on <= t.day as call, d.follow_up_on < t.day as late, case when d.balance_due_on <= t.day and ${balance(sql)} > 0 then ${toCollect(sql, sql`t.day`)} end as owed, d.balance_due_on < t.day as owed_late
    from deals d join stages s on s.id = d.stage_id join workspaces w on w.id = d.workspace_id cross join lateral (select (now() at time zone w.timezone)::date as day) t where d.workspace_id = ${ws.id} and ${isDue(sql)} and (coalesce(d.owner_id, d.won_by) = ${user.id} or (${loose} and ${can(ctx.role, "admin") ? sql`true` : sql`exists (select 1 from conversations v where v.contact_id = d.contact_id and v.team_id = any(${ctx.leads}::uuid[]))`}) or ${standsIn(sql, user.id, can(ctx.role, "admin"))}) order by least(d.follow_up_on, d.balance_due_on) desc nulls last limit 200`;
  const visits = ws.hidden.includes("bookings") ? [] : await sql`select b.id, b.title, b.at, b.status, ${ws.goes_out} and b.on_way_at is null and b.status <> 'change' and b.at < now() + interval '4 hours' as leaving, (select v.id from conversations v where v.id = b.conversation_id and ${seesChat(ctx)}) as conversation_id, c.name, c.username, c.wa_id from bookings b join contacts c on c.id = b.contact_id where b.workspace_id = ${ws.id} and b.user_id = ${user.id} and b.kind = 'visit' and b.status in ('waiting','confirmed','change') and b.at > now() - interval '3 hours' and (b.at at time zone ${ws.timezone})::date = (now() at time zone ${ws.timezone})::date order by b.at limit 20`;
  const [aim] = ws.hidden.includes("pipeline") ? [] : await sql`select m.target::float8 as target, (select coalesce(sum(value), 0)::float8 from deals where workspace_id = m.workspace_id and won_by = m.user_id and won_at >= date_trunc('month', now() at time zone ${ws.timezone}) at time zone ${ws.timezone}) as won from memberships m where m.workspace_id = ${ws.id} and m.user_id = ${user.id} and m.target is not null`;
  const notes = await sql`select n.id, n.body, n.conversation_id, u.name as author from coaching_notes n left join users u on u.id = n.author_id where n.workspace_id = ${ws.id} and n.user_id = ${user.id} and n.seen_at is null order by n.at limit 5`;
  const [mineOpen, people, groups] = me.available ? await Promise.all([
    sql`select v.id, v.preview, v.waiting_since is not null as waiting, c.name, c.username, c.wa_id from conversations v join contacts c on c.id = v.contact_id where v.workspace_id = ${ws.id} and v.status = 'open' and v.assignee_id = ${user.id} order by v.target_at nulls last, v.last_message_at desc limit 50`,
    sql<{ id: string; name: string }[]>`select u.id, u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} and u.id <> ${user.id} and ${isAvailable(sql)} order by u.name`,
    sql<{ id: string; name: string }[]>`select id, name from teams where workspace_id = ${ws.id} order by exists (select 1 from team_members x where x.team_id = teams.id and x.user_id = ${user.id}) desc, name`]) : [[], [], []];
  const held = await sql`select l.id, l.problem, l.conversation_id, c.name, c.username, c.wa_id from later_messages l join conversations v on v.id = l.conversation_id join contacts c on c.id = v.contact_id where l.workspace_id = ${ws.id} and l.author_id = ${user.id} and l.status = 'held' order by l.send_at desc limit 20`;
  return { me, waiting: cloak(ctx, waiting), covered: cloak(ctx, covered), stats, numbers, rules, list, mine, ahead, follow, visits: cloak(ctx, visits), aim, notes, mineOpen: cloak(ctx, mineOpen), people, groups, held: cloak(ctx, held) };
}
