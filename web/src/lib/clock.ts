import type { Db } from "./db";
import { alertUsers } from "./events";
import { UserError } from "./outbound";
import { emitStatus } from "./outgoing-webhooks";
import type { Conversation, Sender, Team, Workspace } from "./types";
import { addWorkingMins, workingSecs } from "./util";

/** Starts the reply clock when a customer begins waiting. Later messages in the same wait don't reset it. */
export async function startClock(db: Db, ws: Workspace, convId: string, at = new Date(), slow = false) {
  const [v] = await db<(Team & { waiting_since: Date | null; known: boolean })[]>`select t.*, v.waiting_since,
      exists (select 1 from messages where conversation_id = v.id and direction = 'out' and sender = 'agent') as known
    from conversations v join teams t on t.id = v.team_id where v.id = ${convId}`;
  if (v.waiting_since) return;
  const mins = v.known ? v.next_reply_mins : v.first_reply_mins, always = v.clock === "always";
  const due = addWorkingMins(ws, at, mins, always), now = new Date();
  // A message that reached us late, after an outage, still counts from when it was written. But nobody could have answered it before now.
  const fair = slow && +now - +at > 60_000 ? addWorkingMins(ws, now, v.cover_mins, always) : due;
  await db`update conversations set waiting_since = ${at}, target_at = ${due}, due_at = ${fair > due ? fair : due}, warn_at = ${addWorkingMins(ws, at, mins * 0.6, always)}, escalated_at = null, missed_by = '{}', misses = '{}', late = false, promises = 0, promised = false where id = ${convId}`;
}
export const stopClock = (db: Db, convId: string) =>
  db`update conversations set waiting_since = null, target_at = null, due_at = null, warn_at = null, escalated_at = null, missed_by = '{}', misses = '{}', late = false, promises = 0, promised = false where id = ${convId}`;

const CLOCK_KEYS = ["waiting_since", "target_at", "due_at", "warn_at", "escalated_at", "missed_by", "misses", "late", "promises", "promised"] as const;
/** Someone closed the chat while the customer was still waiting. A wait that was already late is kept in the results, so closing can't hide it. */
export async function closedWaiting(db: Db, ws: Workspace, v: Conversation, by: string, kind: "closed_waiting" | "no_reply" = "closed_waiting") {
  if (!v.waiting_since) return;
  const [t] = await db<Team[]>`select * from teams where id = ${v.team_id}`, now = new Date();
  if (v.late || (v.target_at && v.target_at < now)) await db`insert into waits (workspace_id, conversation_id, team_id, owner_id, sender, waiting_since, answered_at, work_secs, met, missed_by) values (${ws.id}, ${v.id}, ${v.team_id}, ${v.owner_id}, 'closed', ${v.waiting_since}, ${now}, ${workingSecs(ws, v.waiting_since, now, t.clock === "always")}, false, ${v.misses})`;
  await db`insert into conversation_events (workspace_id, conversation_id, kind, by_user, note) values (${ws.id}, ${v.id}, ${kind}, ${by}, ${JSON.stringify(CLOCK_KEYS.reduce((o, k) => ({ ...o, [k]: v[k] }), {}))})`;
}

/** Someone reopened a chat they had just closed on a waiting customer. The wait goes on from when it began, as if it was never closed. */
export async function reopened(db: Db, ws: Workspace, convId: string, kind: "closed_waiting" | "no_reply" = "closed_waiting") {
  const [e] = await db`select at, note from conversation_events e where conversation_id = ${convId} and kind = ${kind} and at > now() - interval '1 hour' and note <> ''
    and not exists (select 1 from messages m where m.conversation_id = e.conversation_id and m.direction = 'out' and m.sender in ('agent','ai') and m.created_at > e.at) order by at desc limit 1`, [now] = await db`select waiting_since from conversations where id = ${convId} for update`;
  // They wrote again in the meantime, so a new wait has begun and keeps its own clock.
  if (!e || now?.waiting_since) return false;
  // Notes from before version 1.2 hold only the time the wait began.
  const was = e.note.startsWith("{") ? JSON.parse(e.note) : { waiting_since: e.note }, since = new Date(was.waiting_since);
  await db`delete from waits where conversation_id = ${convId} and sender = 'closed' and waiting_since = ${since}`;
  await startClock(db, ws, convId, since);
  if (was.target_at) await db`update conversations set target_at = ${was.target_at}, due_at = ${was.due_at}, warn_at = ${was.warn_at}, escalated_at = ${was.escalated_at}, missed_by = ${was.missed_by}, misses = ${was.misses}, late = ${was.late}, promises = ${was.promises}, promised = ${was.promised} where id = ${convId}`;
  // Time ran on while the clock stood still. Whoever has the chat gets a turn before it counts as missed.
  const [t] = await db<Team[]>`select t.* from teams t join conversations v on v.team_id = t.id where v.id = ${convId}`;
  await db`update conversations set due_at = ${addWorkingMins(ws, new Date(), t.cover_mins, t.clock === "always")}, warn_at = null where id = ${convId} and due_at < now()`;
  return true;
}
/** What they wrote needs no answer. Unlike closing, the chat stays with whoever has it. */
export async function noReply(db: Db, ws: Workspace, convId: string, by: string, lastRead?: string) {
  const [v] = await db<Conversation[]>`select * from conversations where id = ${convId} for update`;
  if (!v?.waiting_since || v.status !== "open") throw new UserError("They aren't waiting any more.");
  const [n] = /^\d{1,18}$/.test(lastRead ?? "") ? await db`select body, kind from messages where conversation_id = ${convId} and direction = 'in' and seq > ${lastRead!} order by seq desc limit 1` : [];
  if (n) throw new UserError(`They just wrote "${(n.body || n.kind).slice(0, 80)}". The clock keeps running.`);
  await closedWaiting(db, ws, v, by, "no_reply");
  await stopClock(db, convId);
  await db`update conversations set needs_human = false, handoff_reason = null, unread = 0 where id = ${convId}`;
}

/** A reply that asks for time. until = when the customer was told to expect the answer. */
export interface Hold { until: Date | null; call?: boolean }
export const MAX_PROMISES = 2;

/** Called for every outgoing message. Ends the wait and records how long it took. */
export async function answered(db: Db, convId: string, sender: Sender, authorId?: string, hold?: Hold, how: string = sender, heard?: string) {
  if (sender === "broadcast") return;
  const [v] = await db<(Conversation & Pick<Team, "clock" | "next_reply_mins">)[]>`select v.*, t.clock, t.next_reply_mins from conversations v join teams t on t.id = v.team_id where v.id = ${convId} for update of v`;
  if (!v || (!v.waiting_since && !hold?.until)) return;
  const [ws] = await db<Workspace[]>`select * from workspaces where id = ${v.workspace_id}`;
  // "We're closed" or "connecting you" is not an answer when a person still has to reply.
  // Neither is "your order is ready" from the till while a complaint waits.
  if ((sender === "bot" || sender === "api") && isHuman(ws, v)) return;
  const now = new Date();
  // The customer wrote again before this reply left, and its writer hadn't seen that. The reply answers what came before, and the new question gets its own clock.
  const [unseen] = heard ? await db`select created_at from messages where conversation_id = ${convId} and direction = 'in' and seq > ${heard} order by seq limit 1` : [];
  if (unseen && v.waiting_since && v.waiting_since >= unseen.created_at) return;
  const always = v.clock === "always", secs = v.waiting_since ? workingSecs(ws, v.waiting_since, now, always) : 0, met = !v.late && now <= v.target_at!;
  // How the person who answered did in the time they had it. Someone who stepped in late, without being asked, isn't judged at all.
  let own: { met: boolean | null; secs: number | null } = { met: null, secs: null };
  if (v.waiting_since && authorId) {
    const [got] = await db`select min(at) as at from conversation_events where conversation_id = ${convId} and to_user = ${authorId} and at >= ${v.waiting_since}`;
    const midway = got.at && +got.at - +v.waiting_since > 60_000, inTurn = !!v.due_at && now <= v.due_at;
    // Whoever stopped the clock themselves gets no extra time from it, so pressing Undo later can't make a late answer count as one in time.
    const [stopped] = await db`select 1 from conversation_events where conversation_id = ${convId} and by_user = ${authorId} and kind in ('no_reply', 'closed_waiting') and at >= ${v.waiting_since} limit 1`;
    if (v.misses.includes(authorId)) own = { met: false, secs };
    else if (stopped) own = { met, secs };
    else if (midway) own = { met: inTurn, secs: workingSecs(ws, got.at, now, always) };
    else if (got.at || authorId === v.assignee_id) own = { met: met || (!v.late && inTurn), secs };
    else if (met) own = { met, secs };
  }
  const [gave] = v.promised ? await db`select by_user from conversation_events where conversation_id = ${convId} and kind = 'promised' and at >= ${v.waiting_since} order by id desc limit 1` : [];
  if (v.waiting_since) await db`insert into waits (workspace_id, conversation_id, team_id, owner_id, answered_by, sender, waiting_since, answered_at, work_secs, met, missed_by, holding, promised, kept, own_met, own_secs, promised_by)
    values (${v.workspace_id}, ${v.id}, ${v.team_id}, ${v.owner_id}, ${authorId ?? null}, ${how}, ${v.waiting_since}, ${now}, ${secs}, ${met}, ${v.misses}, ${!!hold}, ${v.promised}, ${v.promised ? now <= v.target_at! : null}, ${own.met}, ${own.secs}, ${v.promised ? gave?.by_user ?? null : null})`;
  if (!hold) { await stopClock(db, convId); if (unseen) await startClock(db, ws, convId, unseen.created_at); return; }
  if (!hold.until && v.promises >= MAX_PROMISES) return; // Asked to wait twice already, so no more extra time.
  // The customer is still waiting for the real answer, so the clock keeps running to the time they were given.
  const soon = addWorkingMins(ws, now, v.next_reply_mins, always), until = hold.until ?? (v.target_at! > soon ? v.target_at! : soon);
  await db`update conversations set waiting_since = coalesce(waiting_since, ${now}), target_at = ${until}, due_at = ${until}, warn_at = ${new Date(+now + (+until - +now) * 0.75)}, escalated_at = null, late = late or (waiting_since is not null and target_at < ${now}), promises = promises + 1, promised = ${!!hold.until} where id = ${convId}`;
  if (hold.until && !hold.call) await db`insert into conversation_events (workspace_id, conversation_id, kind, by_user, note) values (${v.workspace_id}, ${v.id}, 'promised', ${authorId ?? null}, ${until.toISOString()})`;
}
/** True when a person, not the AI, has to answer. */
export const isHuman = (ws: Pick<Workspace, "ai_enabled">, v: Pick<Conversation, "ai_on" | "needs_human">) => v.needs_human || !v.ai_on || !ws.ai_enabled;

/** A reply that seemed lost did arrive. Puts right what undelivered() did, unless the customer has written again since. */
export async function arrived(db: Db, messageId: string) {
  const [m] = await db`select m.conversation_id, m.sender, m.author_id, m.created_at, v.target_at, v.late, v.handoff_reason from messages m join conversations v on v.id = m.conversation_id where m.id = ${messageId}`;
  if (!["agent", "ai"].includes(m.sender) || m.handoff_reason !== LOST) return;
  await db`update conversations set needs_human = false, handoff_reason = null where id = ${m.conversation_id}`;
  if ((await db`select 1 from messages where conversation_id = ${m.conversation_id} and direction = 'in' and created_at > ${m.created_at} limit 1`).length) return;
  await answered(db, m.conversation_id, m.sender, m.author_id ?? undefined);
  const met = !m.late && !!m.target_at && m.created_at <= m.target_at;
  await db`update waits set answered_at = ${m.created_at}, met = ${met}, own_met = own_met or ${met} where id = (select max(id) from waits where conversation_id = ${m.conversation_id}) and answered_at > now() - interval '5 seconds'`;
}
const LOST = "The last reply was not delivered";
/** A reply the customer never received must not count as answered, so the chat goes back in the queue. */
export async function undelivered(db: Db, messageId: string) {
  await emitStatus(db, messageId);
  const [m] = await db`select m.conversation_id, m.sender, m.workspace_id, m.created_at, m.author_id, m.media_file is not null as file from messages m where m.id = ${messageId}`;
  // A payment reminder someone sent from a deal. They think the customer was asked, and so would the next colleague.
  if (m?.sender === "bot" && m.author_id) {
    const [e] = await db`update deal_events set kind = 'ask_failed' where id = (select e.id from deal_events e join deals d on d.id = e.deal_id where e.workspace_id = ${m.workspace_id} and e.kind = 'asked' and e.by_user = ${m.author_id} and abs(extract(epoch from e.at - ${m.created_at}::timestamptz)) < 10 order by abs(extract(epoch from e.at - ${m.created_at}::timestamptz)) limit 1) returning detail`;
    if (e) await alertUsers(db, m.workspace_id, m.conversation_id, [m.author_id], `Your payment reminder wasn't delivered: ${e.detail}`);
    return;
  }
  if (!m || !["agent", "ai"].includes(m.sender)) return;
  // Something sent after it usually says the same again. But words don't replace a lost file, so only another file does.
  const [later] = await db`select 1 from messages where conversation_id = ${m.conversation_id} and direction = 'out' and sender in ('agent','ai') and status not in ('failed','canceled') and created_at > ${m.created_at} ${m.file ? db`and media_file is not null` : db``} limit 1`;
  if (later) {
    const [v] = await db`select v.assignee_id, c.name from conversations v join contacts c on c.id = v.contact_id where v.id = ${m.conversation_id}`;
    if (m.sender === "agent") await alertUsers(db, m.workspace_id, m.conversation_id, [...new Set([m.author_id, v.assignee_id].filter((x): x is string => !!x))], `One of your ${m.file ? "files" : "messages"} to ${v.name || "a customer"} wasn't delivered. Check the chat`);
    return;
  }
  const [ws] = await db<Workspace[]>`select * from workspaces where id = ${m.workspace_id}`;
  await db`update conversations set ai_on = false, needs_human = true, status = 'open', handoff_reason = ${LOST} where id = ${m.conversation_id}`;
  // The wait it seemed to end never ended, so it comes out of the results and goes on from when the customer first wrote.
  const [wait] = await db`delete from waits where id = (select id from waits where conversation_id = ${m.conversation_id} and sender = ${m.sender} and not holding and abs(extract(epoch from answered_at - ${m.created_at}::timestamptz)) < 10 order by id desc limit 1) returning waiting_since`;
  await startClock(db, ws, m.conversation_id, wait?.waiting_since);
  if (m.sender !== "agent" || !m.author_id) return;
  // They did answer. Whoever holds the chat gets a fair moment to put it right before it moves on, and the promise to the customer stays the same.
  const [t] = await db<(Team & { name: string; holder: string | null })[]>`select t.*, c.name, v.assignee_id as holder from conversations v join teams t on t.id = v.team_id join contacts c on c.id = v.contact_id where v.id = ${m.conversation_id}`;
  await db`update conversations set due_at = greatest(due_at, ${addWorkingMins(ws, new Date(), t.cover_mins, t.clock === "always")}) where id = ${m.conversation_id}`;
  await alertUsers(db, m.workspace_id, m.conversation_id, [...new Set([m.author_id, t.holder].filter((x): x is string => !!x))], `Your reply to ${t.name || "a customer"} wasn't delivered. Send it again, or use another number`);
}
