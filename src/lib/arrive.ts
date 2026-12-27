import { sql, type Db } from "./db";
import { dealsFollow } from "./deals";
import { alertUsers, notify } from "./events";
import { isAvailable, isReachable, person, setHandler } from "./routing";
import type { Conversation } from "./types";

/** Starts and ends working hours. Only at those moments, so what someone switches by hand holds until the next one. Leave always wins, because isAvailable looks at both. */
export async function sweepHours() {
  const flips = await sql<{ workspace_id: string; user_id: string; on: boolean }[]>`update memberships m set shift_on = x.now, available = x.now from (select k.workspace_id, k.user_id, in_hours(k.hours, w.timezone, now()) as now from memberships k join workspaces w on w.id = k.workspace_id where k.hours is not null) x
    where m.workspace_id = x.workspace_id and m.user_id = x.user_id and m.shift_on is distinct from x.now returning m.workspace_id, m.user_id, x.now as on`;
  for (const f of flips) {
    if (!f.on) {
      const [{ n }] = await sql`select count(*)::int as n from conversations where workspace_id = ${f.workspace_id} and assignee_id = ${f.user_id} and status = 'open' and waiting_since is not null`;
      if (n) await alertUsers(sql, f.workspace_id, undefined, [f.user_id], `Your working hours are over, so ${n === 1 ? "a waiting customer moves" : `${n} waiting customers move`} to colleagues. Switch to Available if you're staying`);
    }
    await notify(sql, f.workspace_id);
  }
}
/** Notices who just came in, and shares the queue with them. */
export async function sweepArrivals() {
  const came = await sql<{ workspace_id: string; user_id: string; on_duty: boolean }[]>`update memberships m set on_duty = x.now from (select m.workspace_id, m.user_id, ${isAvailable(sql)} and ${isReachable(sql)} as now from memberships m) x
    where m.workspace_id = x.workspace_id and m.user_id = x.user_id and m.on_duty is distinct from x.now returning m.workspace_id, m.user_id, m.on_duty`;
  for (const p of came) if (p.on_duty) await sql.begin((tx) => arrive(tx, p.workspace_id, p.user_id)).catch((e) => console.error("[arrive]", p.user_id, (e as Error).message));
}

type Row = Conversation & { fresh: boolean };
/**
 * Whoever comes in first is given everything that waited overnight. When a colleague follows, they get their own customers back and a fair share of the rest.
 * Only chats that were given out automatically and that nobody has answered move. The two most urgent stay with whoever has them, because those are being read right now.
 */
export async function arrive(db: Db, wsId: string, userId: string): Promise<number> {
  await db`select pg_advisory_xact_lock(hashtext(${`arrive:${wsId}`}))`;
  const me = await person(db, wsId, userId);
  if (!me?.available || !me.online) return 0;
  const rows = await db<Row[]>`with q as (select v.*, row_number() over (partition by v.assignee_id order by v.target_at, v.id) as place from conversations v where v.workspace_id = ${wsId} and v.status = 'open' and v.waiting_since is not null)
    select q.*, (q.owner_id is null or (q.owner_id = q.assignee_id and q.owner_auto and q.owner_id is distinct from n.owner_id and not exists (select 1 from conversation_events where conversation_id = q.id and kind = 'call_talked') and not exists (select 1 from messages where conversation_id = q.id and sender = 'agent' and direction = 'out'))) as fresh
    from q join workspaces w on w.id = q.workspace_id join numbers n on n.id = q.number_id where q.place > 2 and q.assignee_id is not null and q.assignee_id <> ${userId} and not q.promised and (q.needs_human or not q.ai_on or not w.ai_enabled) and not ${userId} = any(q.misses)
      and (select e.kind in ('assigned','cover','missed') and e.by_user is null from conversation_events e where e.conversation_id = q.id and e.to_user is not null order by e.id desc limit 1)
      and not exists (select 1 from messages where conversation_id = q.id and sender = 'agent' and direction = 'out' and created_at >= q.waiting_since) and (q.owner_id = ${userId} or exists (select 1 from team_members t where t.team_id = q.team_id and t.user_id = ${userId}))
    order by q.target_at, q.id limit 500`;
  const load = new Map((await db<{ id: string; n: number }[]>`select assignee_id as id, count(*)::int as n from conversations where workspace_id = ${wsId} and status = 'open' and waiting_since is not null and assignee_id is not null group by 1`).map((r) => [r.id, r.n]));
  const of = (id: string) => load.get(id) ?? 0;
  let n = 0;
  const take = async (r: Row, kind: string) => {
    // Another worker or a colleague may have moved or answered it a moment ago.
    const [v] = await db<Conversation[]>`select * from conversations where id = ${r.id} and assignee_id = ${r.assignee_id} and date_trunc('milliseconds', waiting_since) = ${r.waiting_since} and status = 'open' for update skip locked`;
    if (!v) return;
    const from = v.assignee_id!;
    await setHandler(db, v, me, kind, kind === "returned" ? "" : `Shared when ${me.name.split(" ")[0]} came in`, undefined, true);
    // Somebody who never spoke to a new customer doesn't keep them.
    if (kind !== "returned" && r.fresh && v.owner_id) { await db`update conversations set owner_id = ${me.id} where id = ${v.id}`; await dealsFollow(db, v.contact_id, me.id, from); }
    // A fair moment to answer. The promise to the customer stays the same.
    await db`update conversations v set due_at = greatest(v.due_at, now() + t.cover_mins * interval '1 minute') from teams t where t.id = v.team_id and v.id = ${v.id}`;
    load.set(from, of(from) - 1); load.set(me.id, of(me.id) + 1); n++;
  };
  for (const r of rows) if (r.owner_id === userId) await take(r, "returned");
  // Their own regular customers stay with the colleague who knows them. Everything else is levelled, most urgent first.
  for (const r of rows) if (r.owner_id !== userId && (r.fresh || r.owner_id !== r.assignee_id) && of(r.assignee_id!) - of(me.id) > 1) await take(r, "assigned");
  if (n) { await alertUsers(db, wsId, undefined, [me.id], `${n === 1 ? "A waiting customer was" : `${n} waiting customers were`} passed to you`); await notify(db, wsId); }
  return n;
}
