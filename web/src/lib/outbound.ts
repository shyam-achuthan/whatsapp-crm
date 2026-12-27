import { emitConsent, emitStatus } from "./outgoing-webhooks";
import { answered, undelivered } from "./clock";
import { addressOf } from "./contacts";
import { sql, type Db, type Json } from "./db";
import { notify } from "./events";
import { enqueue, persist, RetryLater } from "./queue";
import { loadFile } from "./storage";
import type { Contact, Message, PhoneLine, Sender, Template, Workspace } from "./types";
import { fillVars, isHolding, windowOpen } from "./util";
import { markDown } from "./numbers";
import { DOWN_CODES, MetaError, OFFLINE, STOPPED, UNSURE, recipient, send, uploadMedia } from "./whatsapp";

export class UserError extends Error {}

export interface Attached { file: string; mime: string; name: string }
interface Base { workspaceId: string; conversationId: string; sender: Sender; authorId?: string; promise?: Date; /** News, not an answer: a waiting question keeps its clock. */ aside?: boolean; /** The last customer message the writer had on screen. */ heard?: string; /** Reads like "one moment", but its writer says it is the answer. */ final?: boolean }
type Content =
  | { kind: "text"; body: string }
  | { kind: "interactive"; body: string; buttons: string[]; ids?: string[] }
  | { kind: "template"; template: Template; variables: string[]; broadcastId?: string; ids?: string[]; media?: Attached }
  | { kind: "image" | "document" | "audio" | "video"; body: string; file: string; mime: string; name: string };

const withSign = (body: string, sign: string | null) => (sign ? `*${sign}:* ${body}` : body);

/** Records an outgoing message and queues delivery. Every outgoing message in the system goes through here. */
export async function queueMessage(db: Db, b: Base, c: Content): Promise<string> {
  const [conv] = await db<{ last_inbound_at: Date | null; opt_in: string; owner_id: string | null; sign: string | null }[]>`
    select v.last_inbound_at, c.opt_in, v.owner_id, case when t.sign_replies then (select split_part(name, ' ', 1) from users where id = coalesce(v.owner_id, ${b.authorId ?? null})) end as sign
    from conversations v join contacts c on c.id = v.contact_id join teams t on t.id = v.team_id
    where v.id = ${b.conversationId} and v.workspace_id = ${b.workspaceId}`;
  if (!conv) throw new UserError("Conversation not found.");
  let body: string, payload: object | null = null;
  const kept = c.kind === "template" && c.template.file ? { file: c.template.file, name: c.template.file_name!, mime: c.template.file_mime! } : undefined;
  const media = "file" in c ? c : c.kind === "template" && c.template.header ? c.media ?? kept : null;
  if (c.kind === "template") {
    if (c.template.status !== "APPROVED" || !(c.template.supported || (c.template.header && media))) throw new UserError(c.template.header ? "Choose the file this template starts with." : "Only approved templates without extra values can be sent.");
    if (conv.opt_in === "opted_out") throw new UserError("This contact opted out. Templates can't be sent to them.");
    if (c.variables.length < c.template.variable_count || c.variables.some((v) => !v.trim())) throw new UserError("Fill in every template variable.");
    body = fillVars(c.template.body, c.variables);
    payload = { name: c.template.name, language: c.template.language, variables: c.variables, ...(c.template.header && { header: c.template.header.toLowerCase() }), ...(c.ids && { ids: c.ids, buttons: c.template.buttons }) };
  } else {
    if (!windowOpen(conv.last_inbound_at)) throw new UserError("The 24-hour reply window is closed. Send an approved template instead.");
    body = c.body;
    if (c.kind === "interactive") payload = { buttons: c.buttons, ...(c.ids && { ids: c.ids }) };
  }
  if (c.kind === "text" && !body.trim()) throw new UserError("Write a message first.");
  // The customer keeps seeing their usual person, whoever typed it. The author is still recorded.
  const sign = b.sender === "agent" && c.kind !== "template" && c.kind !== "audio" && body.trim() ? conv.sign : null;
  if ("file" in c && withSign(body, sign).length > 1024) throw new UserError(`Text with a photo or file can be up to ${(1024 - (withSign("", sign).length)).toLocaleString("en")} characters. Send the rest as its own message.`);
  if (withSign(body, sign).length > 4096) throw new UserError("WhatsApp messages are limited to 4,096 characters.");
  const [m] = await db<{ id: string }[]>`
    insert into messages (workspace_id, conversation_id, direction, sender, author_id, kind, body, payload, media_file, media_mime, media_name, broadcast_id, on_behalf_of, signed_as)
    values (${b.workspaceId}, ${b.conversationId}, 'out', ${b.sender}, ${b.authorId ?? null}, ${c.kind}, ${body}, ${payload ? sql.json(payload as Json) : null},
      ${media?.file ?? null}, ${media?.mime ?? null}, ${media?.name ?? null}, ${c.kind === "template" ? (c.broadcastId ?? null) : null},
      ${b.sender === "agent" && conv.owner_id !== b.authorId ? conv.owner_id : null}, ${sign}) returning id`;
  if (b.sender !== "broadcast") await db`update conversations set last_message_at = now(), preview = ${(body || media?.name || "").slice(0, 140)} where id = ${b.conversationId}`;
  const hold = b.promise ? { until: b.promise } : b.sender === "agent" && c.kind === "text" && !b.final && isHolding(body) ? { until: null } : undefined;
  if (!b.aside) await answered(db, b.conversationId, b.sender, b.authorId, hold, b.sender, b.heard);
  await enqueue(db, "send", { messageId: m.id }, { group: `out:${b.conversationId}`, priority: b.sender === "broadcast" ? 0 : 10 });
  await notify(db, b.workspaceId, b.conversationId);
  return m.id;
}

/** For automatic messages. One that isn't allowed right now is skipped, because it must never undo storing what the customer wrote. */
export async function trySend(db: Db, b: Base, c: Content): Promise<string | null> {
  try { return await queueMessage(db, b, c); } catch (e) { if (e instanceof UserError) return null; throw e; }
}

/** The same file for many people goes to Meta once. They keep it for 30 days. */
async function uploadOnce(ws: Workspace, phoneId: string | null, m: Message): Promise<string> {
  const [had] = await sql`select media_id from wa_uploads where file = ${m.media_file!} and phone_number_id = ${phoneId ?? ""} and at > now() - interval '25 days'`;
  if (had) return had.media_id;
  const id = await uploadMedia(ws, phoneId, await loadFile(m.media_file!), m.media_mime!, m.media_name!);
  await sql`insert into wa_uploads (file, phone_number_id, media_id) values (${m.media_file!}, ${phoneId ?? ""}, ${id}) on conflict (file, phone_number_id) do update set media_id = excluded.media_id, at = now()`;
  return id;
}

export async function deliver(messageId: string) {
  const [m] = await sql<Message[]>`select * from messages where id = ${messageId}`;
  if (!m || !["queued", "sending"].includes(m.status)) return;
  const done = async (status: string, error: string | null, waId?: string) => {
    // Meta's report can overtake its own answer. What the report says is newer, so "sent" never replaces it.
    await sql`update messages set status = case when ${status === "sent"} and status not in ('queued','sending') then status else ${status} end, error = case when ${status === "sent"} and status not in ('queued','sending') then error else ${error} end, wa_message_id = coalesce(${waId ?? null}, wa_message_id) where id = ${m.id}`;
    if (status === "failed") await undelivered(sql, m.id);
    if (status === "canceled") await emitStatus(sql, m.id);
    await notify(sql, m.workspace_id, m.conversation_id);
  };
  // A worker died mid-send. Meta may have accepted it, so report it instead of risking a duplicate.
  if (m.status === "sending") return done("failed", "Delivery unknown: the worker stopped while sending. Check with the customer before resending.");
  const [ws] = await sql<Workspace[]>`select * from workspaces where id = ${m.workspace_id}`;
  const [c] = await sql<Contact[]>`select c.* from contacts c join conversations v on v.contact_id = c.id where v.id = ${m.conversation_id}`;
  const [line] = await sql<PhoneLine[]>`select n.* from numbers n join conversations v on v.number_id = n.id where v.id = ${m.conversation_id}`;
  if (m.kind === "template" && c.opt_in === "opted_out") return done("canceled", "Contact opted out before delivery.");
  if (m.broadcast_id) {
    const [bc] = await sql`select status from broadcasts where id = ${m.broadcast_id}`;
    if (bc?.status === "canceled") return done("canceled", "Broadcast canceled.");
    // Taken back rather than held, because a waiting message would block the team's own replies to this customer. Resuming picks them up again.
    if (bc?.status === "paused" || !ws.active || (ws.wa_mode === "cloud" && line.health === "down")) { await sql`delete from broadcast_recipients where message_id = ${m.id}`; await sql`delete from messages where id = ${m.id} and status = 'queued'`; return; }
  }
  if (!ws.active) return done("failed", "This workspace is suspended.");
  if (ws.wa_mode === "simulator") {
    await done("sent", null, `sim.${m.id}`);
    await enqueue(sql, "sim_status", { messageId: m.id, status: "delivered" }, { delayMs: 700 });
    return;
  }
  const text = withSign(m.body, m.signed_as);
  let waId: string;
  try {
    let content: { type: string; [k: string]: unknown };
    if (m.kind === "text") content = { type: "text", text: { body: text, preview_url: true } };
    else if (m.kind === "interactive") {
      content = { type: "interactive", interactive: { type: "button", body: { text: m.body }, action: { buttons: m.payload.buttons.map((t: string, i: number) => ({ type: "reply", reply: { id: m.payload.ids?.[i] ?? `b${i}`, title: t } })) } } };
    } else if (m.kind === "template") {
      const vars: string[] = m.payload.variables, ids: string[] = m.payload.ids ?? [];
      content = { type: "template", template: { name: m.payload.name, language: { code: m.payload.language },
        ...((vars.length || ids.length || m.payload.header) && { components: [...(m.payload.header ? [{ type: "header", parameters: [{ type: m.payload.header, [m.payload.header]: { id: await uploadOnce(ws, line.phone_number_id, m), ...(m.payload.header === "document" && { filename: m.media_name }) } }] }] : []), ...(vars.length ? [{ type: "body", parameters: vars.map((text) => ({ type: "text", text })) }] : []), ...ids.map((payload, i) => ({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload }] }))] }) } };
    } else {
      const data = await loadFile(m.media_file!), id = await uploadMedia(ws, line.phone_number_id, data, m.media_mime!, m.media_name!);
      // Opus sound in Ogg shows as a voice note, with the sender's picture and a waveform. Anything else is an ordinary audio file.
      const voice = m.kind === "audio" && m.media_mime === "audio/ogg" && Buffer.from(data.subarray(0, 64)).includes("OpusHead");
      content = { type: m.kind, [m.kind]: { id, ...(voice && { voice }), ...(m.body && m.kind !== "audio" && { caption: text }), ...(m.kind === "document" && { filename: m.media_name }) } };
    }
    await sql`update messages set status = 'sending' where id = ${m.id}`;
    waId = await send(ws, line.phone_number_id, recipient(await addressOf(sql, m.conversation_id)), content, m.id);
  } catch (e) {
    if (!(e instanceof MetaError)) throw e;
    if (e.code === OFFLINE) {
      await sql`update messages set status = 'queued' where id = ${m.id}`;
      // A short outage is waited out. After that the person should know, because an old answer can confuse more than it helps.
      if (Date.now() - +m.created_at < 15 * 60_000) throw new RetryLater(e.message, 15_000, true);
      return done("failed", "Could not reach Meta for 15 minutes. It wasn't sent.");
    }
    if (e.code === UNSURE) return done("failed", "Delivery unknown: Meta didn't confirm it. It may have arrived, so check before sending it again.");
    // An upload can expire or be lost at Meta. Trying again then sends the file afresh.
    if (m.payload?.header && e.code !== OFFLINE) await sql`delete from wa_uploads where file = ${m.media_file}`;
    if (e.code === STOPPED) await stoppedMarketing(sql, ws.id, c.id);
    if (e.retryable) {
      await sql`update messages set status = 'queued' where id = ${m.id}`;
      throw e;
    }
    if (e.code && DOWN_CODES.has(e.code)) await markDown(line, e.message);
    return done("failed", e.message.slice(0, 500));
  }
  // Meta has it. If the database is away for a moment, losing this would make a delivered message look failed.
  await persist(async () => {
    if (line.health === "down") await sql`update numbers set health = 'ok', health_note = null where id = ${line.id}`;
    await done("sent", null, waId);
  });
}
/** Someone who stopped marketing inside WhatsApp is treated like someone who wrote STOP. */
export async function stoppedMarketing(db: Db, wsId: string, contactId: string) {
  const [c] = await db`update contacts set opt_in = 'opted_out', opt_in_at = now(), opt_in_source = 'Stopped marketing messages in WhatsApp' where id = ${contactId} and workspace_id = ${wsId} and opt_in <> 'opted_out' returning wa_id`;
  if (c) await emitConsent(db, wsId, contactId);
  if (c?.wa_id) await db`insert into stops (workspace_id, phone_hash) values (${wsId}, encode(sha256(convert_to(${c.wa_id}, 'UTF8')), 'hex')) on conflict do nothing`;
}
