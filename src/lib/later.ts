import { daytime } from "./bookings";
import { sql, type Db } from "./db";
import { dealsFollow } from "./deals";
import { alertUsers, notify } from "./events";
import { queueMessage, UserError, type Attached } from "./outbound";
import { alertAdmins, emitAssigned } from "./routing";
import type { Conversation, Template, Workspace } from "./types";
import { WINDOW_MS } from "./util";
import { sameTime, timeThere, zoneFor } from "./zones";

export interface Later { id: string; workspace_id: string; conversation_id: string; author_id: string | null; body: string; template_id: string | null; variables: string[]; send_at: Date; status: string; problem: string | null; created_at: Date; even_so: boolean; file: string | null; file_name: string | null; file_mime: string | null }
/** Once a person replies the AI steps back. The first person to deal with a customer becomes their owner. */
export async function takeOver(db: Db, id: string, user: string) {
  const [was] = await db`select assignee_id, owner_id, contact_id from conversations where id = ${id}`;
  const [now] = await db`update conversations set ai_on = false, needs_human = false, handoff_reason = null, unread = 0, status = 'open', assignee_id = coalesce(assignee_id, ${user}),
  owner_id = coalesce(owner_id, assignee_id, (select user_id from memberships m where m.workspace_id = conversations.workspace_id and m.user_id = ${user})) where id = ${id} returning owner_id`;
  if (was && !was.owner_id && now?.owner_id) await dealsFollow(db, was.contact_id, now.owner_id, null);
  if (was && !was.assignee_id) await emitAssigned(db, id, "answered");
}

export async function sendLater(db: Db, ws: Pick<Workspace, "id" | "timezone">, conv: Pick<Conversation, "id" | "last_inbound_at" | "contact_id">, author: string, at: Date, c: { body?: string; template?: Template; variables?: string[]; media?: Attached; evenSo?: boolean }) {
  if (Number.isNaN(+at) || +at < Date.now() + 60_000) throw new UserError("Choose a time in the future.");
  if (+at > Date.now() + 60 * 86_400_000) throw new UserError("Choose a time within the next 60 days.");
  const zone = await zoneFor(db, conv.contact_id);
  if (+daytime(zone, at, 1) !== +at) throw new UserError(sameTime(zone, ws.timezone, at) ? "Choose a time between 9:00 and 20:00, so customers aren't disturbed at night." : `That's ${timeThere(zone, at)} for this customer. Choose a time between 9:00 and 20:00 on their clock.`);
  if (!c.template) {
    if (!c.body?.trim()) throw new UserError("Write a message first.");
    if (c.body.length > 4000) throw new UserError("Keep the message under 4,000 characters.");
    if (!conv.last_inbound_at || +at > +conv.last_inbound_at + WINDOW_MS - 5 * 60_000) throw new UserError("WhatsApp's 24-hour reply window will be closed by then. Schedule a template instead.");
  } else if ((c.variables ?? []).length < c.template.variable_count || c.variables!.some((v) => !v.trim())) throw new UserError("Fill in every template variable.");
  const [{ n }] = await db`select count(*)::int as n from later_messages where conversation_id = ${conv.id} and status = 'waiting'`;
  if (n >= 5) throw new UserError("This chat already has 5 messages waiting to go out.");
  await db`insert into later_messages (workspace_id, conversation_id, author_id, body, template_id, variables, send_at, file, file_name, file_mime, even_so) values (${ws.id}, ${conv.id}, ${author}, ${c.body ?? ""}, ${c.template?.id ?? null}, ${sql.json(c.variables ?? [])}, ${at}, ${c.media?.file ?? null}, ${c.media?.name ?? null}, ${c.media?.mime ?? null}, ${!!c.template && !!c.evenSo})`;
  await notify(db, ws.id, conv.id);
}

/** Sends what is due. Anything that no longer fits the conversation is kept back, and the person who wrote it is told. */
export async function sweepLater() {
  const due = await sql<{ id: string }[]>`select l.id from later_messages l join workspaces w on w.id = l.workspace_id where l.status = 'waiting' and l.send_at <= now() and w.active order by l.send_at limit 100`;
  for (const { id } of due) await sql.begin(async (tx) => {
    const [l] = await tx<Later[]>`select * from later_messages where id = ${id} and status = 'waiting' for update skip locked`;
    if (!l) return;
    const [v] = await tx<Conversation[]>`select * from conversations where id = ${l.conversation_id} for update`;
    const [member] = await tx`select 1 from memberships m join users u on u.id = m.user_id where m.workspace_id = ${l.workspace_id} and m.user_id = ${l.author_id} union all select 1 from users where id = ${l.author_id} and is_agency_admin`;
    const [t] = l.template_id ? await tx<Template[]>`select * from templates where id = ${l.template_id}` : [];
    // Someone else has spoken to them since, or taken them over, so this may now be wrong. Whoever has left doesn't count, because their messages were passed on.
    const [other] = await tx`select u.name, 'wrote to them' as did from messages m join users u on u.id = m.author_id where m.conversation_id = ${v.id} and m.direction = 'out' and m.sender = 'agent' and m.author_id <> ${l.author_id} and m.created_at > ${l.created_at} and exists (select 1 from users x where x.id = u.id and x.is_agency_admin union all select 1 from memberships x where x.workspace_id = ${l.workspace_id} and x.user_id = u.id)
      union all select u.name, 'took over the chat' from conversation_events e join users u on u.id = e.to_user where e.conversation_id = ${v.id} and e.kind in ('handover','transfer') and e.to_user <> ${l.author_id} and e.at > ${l.created_at} and exists (select 1 from users x where x.id = u.id and x.is_agency_admin union all select 1 from memberships x where x.workspace_id = ${l.workspace_id} and x.user_id = u.id) limit 1`;
    let problem = l.even_so && v.waiting_since ? "The customer is waiting for an answer" : !l.even_so && v.last_inbound_at && v.last_inbound_at > l.created_at ? "The customer wrote after you scheduled it" : !member ? "The person who wrote it has left" : other ? `${other.name} ${other.did} after you scheduled it` : +new Date() - +l.send_at > 2 * 3600_000 ? "It would have gone out more than 2 hours late" : null, message: string | null = null;
    if (!problem) try {
      const base = { workspaceId: l.workspace_id, conversationId: v.id, sender: "agent" as const, authorId: l.author_id! };
      message = await queueMessage(tx, base, t ? { kind: "template", template: t, variables: l.variables, ...(l.file && { media: { file: l.file, name: l.file_name!, mime: l.file_mime! } }) } : { kind: "text", body: l.body });
      await takeOver(tx, v.id, l.author_id!);
    } catch (e) { if (!(e instanceof UserError)) throw e; problem = e.message; }
    await tx`update later_messages set status = ${problem ? "held" : "sent"}, problem = ${problem}, message_id = ${message} where id = ${l.id}`;
    const tell = member ? l.author_id : v.assignee_id ?? v.owner_id, text = `A scheduled message wasn't sent. ${problem}`;
    if (problem && tell) await alertUsers(tx, l.workspace_id, v.id, [tell], text); else if (problem) await alertAdmins(tx, l.workspace_id, text, v.id);
    await notify(tx, l.workspace_id, v.id);
  }).catch((e) => console.error("[later]", id, (e as Error).message));
}
