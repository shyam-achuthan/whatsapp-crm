import { alertAgency } from "./agency";
import { isHuman } from "./clock";
import { sql, type Db } from "./db";
import { dealsFollow } from "./deals";
import { alertUsers, notify } from "./events";
import { queueMessage, UserError } from "./outbound";
import { emit } from "./outgoing-webhooks";
import type { Conversation, Team, Workspace } from "./types";
import { addWorkingMins, windowOpen } from "./util";

/** Someone who is switched to Available and not on leave. Expects memberships aliased as m. */
export const isAvailable = (db: Db) => db`(m.available and not exists (select 1 from absences a where a.workspace_id = m.workspace_id and a.user_id = m.user_id and now() between a.starts_at and a.ends_at))`;
export const isOnline = (db: Db) => db`coalesce(m.last_seen_at > now() - interval '2 minutes', false)`;
/** Online, or carrying a phone that alerts them. */
export const isReachable = (db: Db) => db`(${isOnline(db)} or exists (select 1 from push_devices pd where pd.user_id = m.user_id))`;

interface Person { id: string; name: string; available: boolean; online: boolean }
export async function person(db: Db, wsId: string, id: string | null): Promise<Person | undefined> {
  if (!id) return;
  const [p] = await db<Person[]>`select u.id, u.name, ${isAvailable(db)} as available, ${isReachable(db)} as online from memberships m join users u on u.id = m.user_id where m.workspace_id = ${wsId} and m.user_id = ${id}`;
  return p;
}
/** Best person to take a chat: online first, then fewest customers waiting on them, then whoever was given one longest ago. */
async function pick(db: Db, wsId: string, teamId: string | null, not: string[], onlineOnly = false): Promise<Person | undefined> {
  const [p] = await db<Person[]>`select u.id, u.name, true as available, ${isReachable(db)} as online from memberships m join users u on u.id = m.user_id
    where m.workspace_id = ${wsId} and ${isAvailable(db)} and not m.user_id = any(${not}::uuid[]) ${onlineOnly ? db`and ${isReachable(db)}` : db``}
      and ${teamId ? db`exists (select 1 from team_members t where t.team_id = ${teamId} and t.user_id = m.user_id)` : db`m.role in ('owner','admin')`}
    order by ${isOnline(db)} desc, ${isReachable(db)} desc, (select count(*) from conversations c where c.workspace_id = m.workspace_id and c.assignee_id = m.user_id and c.status = 'open' and c.waiting_since is not null),
      m.last_assigned_at nulls first, u.name limit 1`;
  return p;
}
const first = (n?: string) => n?.split(" ")[0] ?? "Someone";
const contactOf = async (db: Db, convId: string) => (await db`select coalesce(nullif(c.name, ''), '@' || c.username, 'Number ending ' || right(c.wa_id, 4), 'A customer') as name, c.id, c.wa_id from contacts c join conversations v on v.contact_id = c.id where v.id = ${convId}`)[0];

/** Changes who must reply. The owner is set once, by the first assignment, and is left alone after that. */
export async function setHandler(db: Db, v: Conversation, to: Person, kind: string, note = "", by?: string, quiet = false) {
  await db`update conversations set assignee_id = ${to.id}, owner_id = coalesce(owner_id, ${to.id}), owner_auto = owner_auto or owner_id is null where id = ${v.id}`;
  if (!v.owner_id) await dealsFollow(db, v.contact_id, to.id, null);
  await db`update memberships set last_assigned_at = clock_timestamp() where workspace_id = ${v.workspace_id} and user_id = ${to.id}`;
  await db`insert into conversation_events (workspace_id, conversation_id, kind, from_user, to_user, by_user, note) values (${v.workspace_id}, ${v.id}, ${kind}, ${v.assignee_id}, ${to.id}, ${by ?? null}, ${note})`;
  const c = await contactOf(db, v.id);
  await emit(db, v.workspace_id, "conversation.assigned", { conversation_id: v.id, contact_id: c.id, name: c.name, phone: c.wa_id, assigned_to: to.name, reason: kind });
  if (quiet) return;
  if (to.id !== by) await alertUsers(db, v.workspace_id, v.id, [to.id], kind === "assigned" ? `${c.name} is waiting for you` : `${c.name} was passed to you`);
  else await notify(db, v.workspace_id, v.id);
}

/** Tells other systems about a new handler when nobody was picked: someone started the chat, answered it first, or took over from a leaver. */
export async function emitAssigned(db: Db, convId: string, reason: string) {
  const [v] = await db`select v.id, v.workspace_id, u.name from conversations v join users u on u.id = v.assignee_id where v.id = ${convId}`;
  if (!v) return;
  const c = await contactOf(db, convId);
  await emit(db, v.workspace_id, "conversation.assigned", { conversation_id: v.id, contact_id: c.id, name: c.name, phone: c.wa_id, assigned_to: v.name, reason });
}
/** Whoever gets a chat in the middle of a wait has a fair moment to answer it. The promise to the customer (target_at) stays the same. Once per person per wait, so moving a chat around buys no extra time. */
export async function fairTurn(db: Db, convId: string, userId: string | null) {
  const [v] = await db<(Conversation & { again: boolean })[]>`select v.*, (select count(*) > 1 from conversation_events e where e.conversation_id = v.id and e.to_user = ${userId} and e.at >= v.waiting_since) as again from conversations v where v.id = ${convId}`;
  if (!v.waiting_since || v.again || (userId && v.misses.includes(userId)) || Date.now() - +v.waiting_since < 60_000) return;
  const [ws] = await db<Workspace[]>`select * from workspaces where id = ${v.workspace_id}`, [t] = await db<Team[]>`select * from teams where id = ${v.team_id}`;
  await db`update conversations set due_at = greatest(due_at, ${addWorkingMins(ws, new Date(), t.cover_mins, t.clock === "always")}) where id = ${v.id}`;
}

/** Makes sure someone who can reply holds this chat. fresh = the customer is starting a new conversation, so they go back to their owner. */
export async function ensureHandler(db: Db, convId: string, fresh = false) {
  const [v] = await db<Conversation[]>`select * from conversations where id = ${convId} for update`;
  const [team] = await db<Team[]>`select * from teams where id = ${v.team_id}`;
  const now = await person(db, v.workspace_id, v.assignee_id), owner = await person(db, v.workspace_id, v.owner_id);
  const give = async (to: Person, kind: string, note = "") => { await setHandler(db, v, to, kind, note); await fairTurn(db, v.id, to.id); };
  // The owner comes first whenever whoever has it can't answer, unless the owner just missed this one.
  const drops = !!now && (!now.available || (team.prefer_online && !now.online && !!owner?.available && owner.online));
  const want = owner && (fresh || !now || (drops && !v.missed_by.includes(owner.id))) ? owner : now;
  // An offline person only keeps the chat when nobody else in the group is online either.
  const swap = want?.available && !want.online && team.prefer_online ? await pick(db, v.workspace_id, team.id, [want.id], true) : undefined;
  if (want?.available && !swap) {
    if (want.id === v.assignee_id) return;
    return give(want, v.assignee_id && want.id === v.owner_id ? "returned" : "assigned");
  }
  if (want && !want.available) {
    // Someone already covering well shouldn't be replaced just because the owner is still away.
    if (now?.available && now.id !== want.id) return;
    const [a] = await db`select cover_id from absences where workspace_id = ${v.workspace_id} and user_id = ${want.id} and now() between starts_at and ends_at order by starts_at limit 1`;
    const cover = await person(db, v.workspace_id, a?.cover_id);
    if (cover?.available) return give(cover, "cover", `${first(want.name)} is away`);
  }
  const next = swap ?? (await pick(db, v.workspace_id, team.id, v.missed_by)) ?? (await pick(db, v.workspace_id, team.overflow_team_id ?? team.id, v.missed_by)) ?? (await pick(db, v.workspace_id, null, v.missed_by));
  if (next && next.id !== v.assignee_id) await give(next, want ? "cover" : "assigned", want ? `${first(want.name)} is ${want.available ? "offline" : "away"}` : "");
}

/** A person passes a chat on. transfer also makes the new person the customer's owner. */
export async function handover(db: Db, v: Conversation, o: { userId?: string; teamId?: string; note: string; transfer: boolean; by: string; quiet?: boolean }) {
  if (o.teamId && o.teamId !== v.team_id) {
    const [t] = await db<Team[]>`select * from teams where id = ${o.teamId} and workspace_id = ${v.workspace_id}`;
    if (!t) throw new UserError("That group no longer exists.");
    await db`update conversations set team_id = ${t.id} where id = ${v.id}`;
  }
  const teamId = o.teamId ?? v.team_id;
  const to = o.userId ? await person(db, v.workspace_id, o.userId) : await pick(db, v.workspace_id, teamId, [v.assignee_id, o.by].filter((x): x is string => !!x));
  if (!to) throw new UserError(o.userId ? "That person isn't in this workspace." : "Nobody else in that group is available right now.");
  if (!to.available) throw new UserError(`${first(to.name)} is away. Choose someone else.`);
  await setHandler(db, v, to, o.transfer ? "transfer" : "handover", o.note, o.by, o.quiet);
  // Passed to a person, so a person answers. They can switch the AI back on.
  await db`update conversations set ai_on = false, needs_human = needs_human or waiting_since is not null, handoff_reason = case when waiting_since is not null and not needs_human then 'Handed over by a colleague' else handoff_reason end where id = ${v.id}`;
  if (o.transfer) { await db`update conversations set owner_id = ${to.id}, owner_auto = false where id = ${v.id}`; await dealsFollow(db, v.contact_id, to.id, v.owner_id, o.by); }
  if (v.waiting_since) {
    // The new person gets a fair cover period, but the promise to the customer (target_at) stays the same.
    const [{ clock, cover_mins }] = await db<Team[]>`select * from teams where id = ${teamId}`;
    const [ws] = await db<Workspace[]>`select * from workspaces where id = ${v.workspace_id}`;
    if (v.misses.includes(to.id)) return to.id; // They already had their turn, so going round in circles buys no extra time.
    const least = addWorkingMins(ws, new Date(), cover_mins, clock === "always");
    await db`update conversations set due_at = greatest(due_at, ${least}), missed_by = '{}', escalated_at = null where id = ${v.id}`;
  }
  return to.id;
}

const admins = async (db: Db, wsId: string) => (await db<{ id: string }[]>`select user_id as id from memberships where workspace_id = ${wsId} and role in ('owner','admin')`).map((r) => r.id);
/** Tells the people in charge. A brand that has nobody yet still has the company, who only hears that something is wrong, not about whom. */
export async function alertAdmins(db: Db, wsId: string, text: string, convId?: string) {
  const who = await admins(db, wsId);
  if (!who.length) await alertAgency(db, wsId, "Something needs an admin, but nobody has been invited yet");
  await alertUsers(db, wsId, convId, who, text);
}

/** One alert with a count, at most every so often. On a bad day an alert for each chat would only be noise. */
async function tellLate(db: Db, wsId: string, mins: number) {
  const [due] = await db`insert into app_state (name) values (${`late:${wsId}`}) on conflict (name) do update set at = now() where app_state.at < now() - ${mins} * interval '1 minute' returning name`;
  if (!due) return;
  const [{ n }] = await db`select count(*)::int as n from conversations where workspace_id = ${wsId} and status = 'open' and waiting_since is not null and target_at < now()`;
  await alertAdmins(db, wsId, `${n} ${n === 1 ? "customer is" : "customers are"} waiting past the reply target, and nobody is free`);
}
/** A group's leads hear about their own group. Admins among them already have an alert. */
async function tellLeads(db: Db, v: Conversation, team: Team, text: string, but?: string) {
  const who = (await db`select t.user_id as id from team_members t join memberships m on m.workspace_id = t.workspace_id and m.user_id = t.user_id where t.team_id = ${team.id} and t.lead and m.role = 'agent' and t.user_id is distinct from ${but ?? null}`).map((r) => r.id as string);
  if (!who.length) return;
  const [{ n }] = await db`select count(*)::int as n from conversations where team_id = ${team.id} and status = 'open' and waiting_since is not null and target_at < now()`;
  if (n < 3) return alertUsers(db, v.workspace_id, v.id, who, text);
  const [due] = await db`insert into app_state (name) values (${`late:${v.workspace_id}:${team.id}`}) on conflict (name) do update set at = now() where app_state.at < now() - interval '10 minutes' returning name`;
  if (due) await alertUsers(db, v.workspace_id, undefined, who, `${n} customers in ${team.name} are waiting past the reply target`);
}

/** Time is up: move the chat to the next person, or tell the admins when there's no one left. */
async function overdue(db: Db, ws: Workspace, v: Conversation) {
  const [team] = await db<Team[]>`select * from teams where id = ${v.team_id}`;
  // Only someone who could have answered is counted as missing it. Not a person whose day is over, and not while the AI had the chat.
  const had = await person(db, ws.id, v.assignee_id), theirs = isHuman(ws, v), charged = !!had?.available && theirs;
  const missed = [...new Set([...v.missed_by, ...(charged ? [had!.id] : [])])];
  if (!theirs) await db`update conversations set ai_on = false, needs_human = true, handoff_reason = 'The AI did not answer in time' where id = ${v.id}`;
  await db`update conversations set missed_by = ${missed}, misses = ${[...new Set([...v.misses, ...missed])]}, warn_at = null, due_at = ${addWorkingMins(ws, new Date(), team.cover_mins, team.clock === "always")} where id = ${v.id}`;
  const owner = v.owner_id && !missed.includes(v.owner_id) ? await person(db, ws.id, v.owner_id) : undefined;
  const within = owner?.available && owner.online ? owner : await pick(db, ws.id, team.id, missed);
  const next = within ?? (team.overflow_team_id ? await pick(db, ws.id, team.overflow_team_id, missed) : undefined) ?? (await pick(db, ws.id, null, missed));
  const c = await contactOf(db, v.id);
  if (next && next.id === v.assignee_id) return alertUsers(db, ws.id, v.id, [next.id], `${c.name} is waiting for you`);
  // The group is out of people. Its leads should know, even though someone outside it can still help. Once per wait.
  if (next && !within) {
    const [told] = await db`select 1 from conversation_events e where e.conversation_id = ${v.id} and e.at >= ${v.waiting_since} and e.kind in ('missed','cover') and not exists (select 1 from team_members t where t.team_id = ${team.id} and t.user_id = e.to_user) limit 1`;
    if (!told) await tellLeads(db, v, team, `Nobody in ${team.name} answered ${c.name} in time. ${first(next.name)} has the chat now`, next.id);
  }
  if (next) return setHandler(db, v, next, charged ? "missed" : had ? "cover" : "assigned", charged || !had ? "" : theirs ? `${first(had.name)} is away` : "The AI didn't answer in time");
  if (v.escalated_at) return tellLate(db, ws.id, 30);
  const [{ n }] = await db`select count(*)::int as n from conversations where workspace_id = ${ws.id} and status = 'open' and escalated_at > now() - interval '10 minutes'`;
  if (n < 3) await alertAdmins(db, ws.id, `Overdue: ${c.name} is still waiting in ${team.name}`, v.id);
  else await tellLate(db, ws.id, 10);
  await tellLeads(db, v, team, `Overdue: ${c.name} is still waiting in ${team.name}`);
  await db`update conversations set escalated_at = now(), needs_human = true where id = ${v.id}`;
  await db`insert into conversation_events (workspace_id, conversation_id, kind, from_user, note) values (${ws.id}, ${v.id}, 'escalated', ${v.assignee_id}, ${team.name})`;
  await emit(db, ws.id, "conversation.overdue", { conversation_id: v.id, contact_id: c.id, name: c.name, phone: c.wa_id, group: team.name, waiting_since: v.waiting_since });
  if (team.holding_message.trim() && windowOpen(v.last_inbound_at)) await queueMessage(db, { workspaceId: ws.id, conversationId: v.id, sender: "bot" }, { kind: "text", body: team.holding_message });
}

/** Runs every few seconds. Everything it needs is in the database, so a restart loses nothing. */
export async function sweepDesk() {
  const due = await sql<{ id: string }[]>`select v.id from conversations v join workspaces w on w.id = v.workspace_id
    where w.active and v.status = 'open' and v.waiting_since is not null and (v.due_at <= now() or v.warn_at <= now()
      or ((v.needs_human or not v.ai_on or not w.ai_enabled) and not exists (select 1 from memberships m where m.workspace_id = v.workspace_id and m.user_id = v.assignee_id and ${isAvailable(sql)})))
    order by v.due_at limit 200`;
  for (const { id } of due) {
    try {
      await sql.begin(async (tx) => {
        const [v] = await tx<Conversation[]>`select * from conversations where id = ${id} and status = 'open' and waiting_since is not null for update skip locked`;
        if (!v) return;
        const [ws] = await tx<Workspace[]>`select * from workspaces where id = ${v.workspace_id}`;
        if (v.due_at && v.due_at <= new Date()) return overdue(tx, ws, v);
        if (isHuman(ws, v)) await ensureHandler(tx, id);
        if (v.warn_at && v.warn_at <= new Date()) {
          const [n] = await tx`update conversations set warn_at = null where id = ${id} returning assignee_id`;
          if (n.assignee_id && isHuman(ws, v)) await alertUsers(tx, ws.id, id, [n.assignee_id], `Reply due soon: ${(await contactOf(tx, id)).name}`);
        }
      });
    } catch (e) { console.error("[desk]", id, (e as Error).message); }
  }
}
