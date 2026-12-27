import { sql, type Db } from "./db";
import { theirZone } from "./zones";
import { conversationFor, pickNumber } from "./contacts";
import { notify } from "./events";
import { queueMessage, UserError } from "./outbound";
import { enqueue } from "./queue";
import type { Contact, Template, Workspace } from "./types";
import { daytime } from "./bookings";
import { alertAdmins } from "./routing";
import { personalize } from "./util";

export interface Audience { tags?: string[]; /** Wrote to us within this many days. */ wrote?: number; /** Hasn't written for at least this many days. */ quiet?: number; bought?: "yes" | "no"; source?: string; /** Leaves out anyone who got another broadcast in this many days. */ gap?: number; /** Counts people who are waiting for a reply too. Never set when sending. */ everyone?: boolean }
/** Who a broadcast reaches, always opted-in people only. Expects contacts aliased as c. */
export function reach(db: Db, wsId: string, a: Audience, except: string | null = null) {
  const last = db`(select max(v.last_inbound_at) from conversations v where v.contact_id = c.id)`;
  return db`c.workspace_id = ${wsId} and c.opt_in = 'opted_in' ${a.everyone ? db`` : db`and not exists (select 1 from conversations w where w.contact_id = c.id and w.status = 'open' and w.waiting_since is not null)`} ${a.tags?.length ? db`and c.tags && ${a.tags}` : db``}
    ${a.wrote ? db`and ${last} > now() - ${a.wrote} * interval '1 day'` : db``} ${a.quiet ? db`and coalesce(${last}, c.created_at) < now() - ${a.quiet} * interval '1 day'` : db``}
    ${a.bought ? db`and ${a.bought === "yes" ? db`` : db`not`} exists (select 1 from deals d where d.contact_id = c.id and d.won_at is not null)` : db``} ${a.source ? db`and c.lead_source = ${a.source}` : db``}
    ${a.gap ? db`and not exists (select 1 from broadcast_recipients r join messages m on m.id = r.message_id where r.contact_id = c.id and r.broadcast_id is distinct from ${except}::uuid and m.status not in ('failed','canceled') and m.created_at > now() - ${a.gap} * interval '1 day')` : db``}`;
}
export const countReach = async (db: Db, wsId: string, a: Audience) => (await db`select count(*)::int as n from contacts c where ${reach(db, wsId, a)}`)[0].n as number;

export interface Results { reached: number; replied: number; left: number; won: number; value: number }
/** A reply or sale counts for the last broadcast the customer got before it, so two broadcasts never claim the same one. */
const latest = (db: Db, at: ReturnType<Db>, anyNumber = false) => db`not exists (select 1 from messages n where ${anyNumber ? db`n.conversation_id in (select id from conversations where contact_id = r.contact_id)` : db`n.conversation_id = m.conversation_id`} and n.broadcast_id is not null and n.id <> m.id and n.status not in ('failed','canceled') and n.created_at > m.created_at and n.created_at <= ${at})`;
const got = (db: Db) => db`broadcast_recipients r join messages m on m.id = r.message_id and m.status in ('sent','delivered','read') join contacts c on c.id = r.contact_id`;
const firstReply = (db: Db) => db`lateral (select i.created_at, i.body, i.kind from messages i where i.conversation_id = m.conversation_id and i.direction = 'in' and i.created_at > m.created_at and i.created_at < m.created_at + interval '3 days' and regexp_replace(lower(trim(i.body)), '[.!]+$', '') not in ('stop','unsubscribe','opt out','stop promotions') order by i.created_at limit 1) x`;
export async function results(db: Db, id: string): Promise<Results> {
  const [a] = await db<Results[]>`select count(*)::int as reached, count(x.created_at) filter (where ${latest(db, db`x.created_at`)})::int as replied, count(*) filter (where c.opt_in = 'opted_out' and c.opt_in_at > m.created_at and c.opt_in_at < m.created_at + interval '3 days')::int as left from ${got(db)} left join ${firstReply(db)} on true where r.broadcast_id = ${id}`;
  const [d] = await db`select count(*)::int as won, coalesce(sum(d.value), 0)::float8 as value from ${got(db)} join deals d on d.contact_id = c.id and d.won_at > m.created_at and d.won_at < m.created_at + interval '14 days' where r.broadcast_id = ${id} and ${latest(db, db`d.won_at`, true)}`;
  return { ...a, won: d.won, value: d.value };
}
export const repliers = (db: Db, id: string) => db<{ conversation_id: string; name: string; username: string | null; wa_id: string | null; body: string; kind: string; at: Date; waiting: boolean }[]>`select m.conversation_id, c.name, c.username, c.wa_id, x.body, x.kind, x.created_at as at, v.waiting_since is not null as waiting
  from ${got(db)} join ${firstReply(db)} on true join conversations v on v.id = m.conversation_id where r.broadcast_id = ${id} and ${latest(db, db`x.created_at`)} order by (v.waiting_since is not null) desc, x.created_at desc limit 100`;

export async function startDue() {
  const due = await sql<{ id: string }[]>`update broadcasts set status = 'running', resume_at = null where status = 'scheduled' and coalesce(resume_at, scheduled_at) <= now() returning id`;
  for (const b of due) await enqueue(sql, "broadcast", { id: b.id }, { group: `bc:${b.id}` });
}

const FAILS = 20;
/** Lets a broadcast try again for people whose message failed. Never where it might have arrived after all. */
export const retryable = (db: Db, id: string) => db`select r.contact_id from broadcast_recipients r join messages m on m.id = r.message_id where r.broadcast_id = ${id} and m.status = 'failed' and coalesce(m.error, '') not like 'Delivery unknown%' and coalesce(m.error, '') not like 'Could not reach Meta:%'`;
export async function sendAgain(db: Db, wsId: string, id: string) {
  const [b] = await db`select id, status from broadcasts where id = ${id} and workspace_id = ${wsId} and status in ('paused','completed') for update`;
  if (!b) throw new UserError("This broadcast already changed. Refresh to see its status.");
  const gone = await db`delete from broadcast_recipients where broadcast_id = ${id} and contact_id in (${retryable(db, id)}) returning contact_id`;
  if (!gone.length) throw new UserError("There's nobody to send it to again.");
  await db`update broadcasts set status = 'scheduled', problem = null, resume_at = null, completed_at = null, resumed_at = now(), only_to = ${b.status === "completed" ? gone.map((g) => g.contact_id as string) : db`only_to`} where id = ${id}`;
  return gone.length;
}
/** Puts a broadcast that can't go on into a state someone can see and act on. */
export async function stopBroadcast(db: Db, id: string, why: string) {
  const [b] = await db`update broadcasts set status = 'paused', problem = ${why.slice(0, 300)} where id = ${id} and status = 'running' returning workspace_id, name`;
  if (b) { await alertAdmins(db, b.workspace_id, `Broadcast "${b.name}" stopped. ${why}`); await notify(db, b.workspace_id); }
  return false;
}
/** Sends one second's worth of messages, then reschedules itself. */
export async function broadcastTick(p: { id: string }) {
  const more = await sql.begin(async (tx) => {
    const [b] = await tx`select * from broadcasts where id = ${p.id} for update`;
    if (!b || b.status !== "running") return false;
    const [ws] = await tx<Workspace[]>`select * from workspaces where id = ${b.workspace_id}`;
    const [t] = await tx<Template[]>`select * from templates where id = ${b.template_id}`;
    if (!t || t.status !== "APPROVED" || !(t.supported || (t.header && b.file))) return stopBroadcast(tx, b.id, `The template ${!t ? "was removed" : t.status === "APPROVED" && t.header ? `"${t.name}" has no file to open with. Keep one with it, then resume` : `"${t.name}" is no longer approved`}`);
    if (!ws.active) return stopBroadcast(tx, b.id, "This brand is suspended");
    const [line] = b.number_id ? await tx`select label, active, health from numbers where id = ${b.number_id}` : [];
    if (line && (!line.active || line.health === "down")) return stopBroadcast(tx, b.id, `${line.label} can't send messages right now. Resume when it works again`);
    // Many failures in a row mean something is wrong for everyone, so the rest of the audience is kept.
    const lately = await tx`select m.status, m.error from broadcast_recipients r join messages m on m.id = r.message_id where r.broadcast_id = ${b.id} and m.status not in ('queued','sending','canceled') and m.created_at > coalesce(${b.resumed_at}::timestamptz, ${b.created_at}) order by m.seq desc limit ${FAILS}`;
    if (lately.length === FAILS && lately.every((x) => x.status === "failed")) return stopBroadcast(tx, b.id, `The last ${FAILS} messages all failed: ${lately[0].error ?? "no reason given"}`);
    // Re-evaluated every tick, so someone who opts out mid-broadcast is dropped.
    const rest = tx`from contacts c join workspaces w on w.id = c.workspace_id where ${reach(tx, ws.id, { ...(b.filter as Audience), tags: b.audience_tags }, b.id)}
      and c.created_at <= ${b.scheduled_at > b.created_at ? b.scheduled_at : b.created_at}
      ${b.only_to ? tx`and c.id = any(${b.only_to}::uuid[])` : tx``}
      and not exists (select 1 from broadcast_recipients r where r.broadcast_id = ${b.id} and r.contact_id = c.id)`;
    // Offers don't arrive at night, by the customer's own clock. Whoever is asleep gets theirs in their morning.
    const next = await tx<Contact[]>`select c.* ${rest} and extract(hour from now() at time zone ${theirZone(tx)}) between 9 and 19 order by c.id limit ${ws.send_rate}`;
    if (!next.length) {
      const now = new Date(), asleep = await tx<{ zone: string }[]>`select distinct ${theirZone(tx)} as zone ${rest}`;
      if (asleep.length) { await tx`update broadcasts set status = 'scheduled', resume_at = ${new Date(Math.min(...asleep.map((z) => +daytime(z.zone, now, 1))))}, holding = null where id = ${b.id}`; await notify(tx, ws.id); return false; }
    }
    // Replies to a broadcast land on the same people. If they are already behind, the rest waits for them to catch up.
    if (b.hold_late !== null) {
      const [{ n }] = await tx`select count(*)::int as n from conversations where workspace_id = ${ws.id} and status = 'open' and target_at < now()`;
      if (n > b.hold_late) {
        const tell = !b.held_at || +b.held_at < Date.now() - 4 * 3600_000;
        await tx`update broadcasts set status = 'scheduled', resume_at = now() + interval '3 minutes', holding = ${n}, held_at = ${tell ? tx`now()` : tx`held_at`} where id = ${b.id}`;
        if (tell) await alertAdmins(tx, ws.id, `Broadcast "${b.name}" is waiting. ${n} ${n === 1 ? "customer is" : "customers are"} late for an answer`);
        await notify(tx, ws.id); return false;
      }
      if (b.holding !== null) await tx`update broadcasts set holding = null where id = ${b.id}`;
    }
    for (const c of next) {
      const vars = (b.variables as string[]).map((v) => personalize(v, c));
      if (vars.some((v) => !v.trim())) {
        await tx`insert into broadcast_recipients (broadcast_id, contact_id, skipped) values (${b.id}, ${c.id}, 'A template variable is empty for this contact')`;
        continue;
      }
      // Closed until they reply, so a large broadcast does not flood the inbox.
      const conv = await conversationFor(tx, ws.id, c.id, b.number_id ?? (await pickNumber(tx, ws.id, c.id)), "closed");
      const id = await queueMessage(tx, { workspaceId: ws.id, conversationId: conv.id, sender: "broadcast" }, { kind: "template", template: t, variables: vars, broadcastId: b.id, ...(b.file && t.header && { media: { file: b.file, name: b.file_name, mime: b.file_mime } }) });
      await tx`insert into broadcast_recipients (broadcast_id, contact_id, message_id) values (${b.id}, ${c.id}, ${id})`;
    }
    if (!next.length) await tx`update broadcasts set status = 'completed', completed_at = now() where id = ${b.id}`;
    await notify(tx, ws.id);
    return next.length > 0;
  });
  if (more) await enqueue(sql, "broadcast", p, { group: `bc:${p.id}`, delayMs: 1000 });
}

/** The broadcast a waiting chat (aliased as v) is answering: the customer wrote within 3 days of it, and nobody has replied since. */
export const castOf = (db: Db) => db`(select k.name from messages b join broadcasts k on k.id = b.broadcast_id where v.status = 'open' and v.waiting_since is not null and b.conversation_id = v.id and b.status not in ('failed','canceled') and b.created_at < v.waiting_since and b.created_at > v.waiting_since - interval '3 days'
  and not exists (select 1 from messages o where o.conversation_id = v.id and o.direction = 'out' and o.sender in ('agent','ai') and o.created_at > b.created_at) order by b.created_at desc limit 1)`;
