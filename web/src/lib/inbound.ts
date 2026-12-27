import { answerSolved } from "./solved";
import { answerBooking } from "./bookings";
import { createDeal } from "./deals";
import { readReferral, saveReferral } from "./sources";
import { sql, type Db } from "./db";
import { closedNote, runInbound } from "./automations";
import { arrived, startClock, undelivered } from "./clock";
import { guardsFor, offLimits } from "./guards";
import { handoff } from "./handoff";
import { conversationFor, matchContact } from "./contacts";
import { alertUsers, notify } from "./events";
import { stoppedMarketing, trySend } from "./outbound";
import { emit, emitConsent, emitStatus } from "./outgoing-webhooks";
import { enqueue, RetryLater } from "./queue";
import { ensureHandler } from "./routing";
import { plainType, removeFile, saveFile } from "./storage";
import type { Workspace } from "./types";
import { downloadMedia, STOPPED } from "./whatsapp";

const STOP_WORDS = new Set(["stop", "unsubscribe", "opt out", "stop promotions"]);
const START_WORDS = new Set(["start", "subscribe", "opt in"]);
const MEDIA = new Set(["image", "document", "audio", "video", "sticker"]);

/** Turns any Meta message object into text we can show, search and hand to the AI. */
export function readMessage(m: any): { kind: string; body: string; mediaId?: string; mediaName?: string; button?: string } {
  if (m.type === "text") return { kind: "text", body: m.text?.body ?? "" };
  if (m.type === "button") return { kind: "text", body: m.button?.text ?? "", button: m.button?.payload };
  if (m.type === "interactive") return { kind: "text", body: m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "", button: m.interactive?.button_reply?.id };
  if (m.type === "location") return { kind: "location", body: [m.location?.name, m.location?.address, `${m.location?.latitude}, ${m.location?.longitude}`].filter(Boolean).join(" · ") };
  if (MEDIA.has(m.type)) return { kind: m.type === "sticker" ? "image" : m.type, body: m[m.type]?.caption ?? "", mediaId: m[m.type]?.id, mediaName: m[m.type]?.filename };
  if (m.type === "order") return { kind: "text", body: [`Order from the catalogue:`, ...(m.order?.product_items ?? []).map((i: any) => `${i.quantity} × ${i.product_retailer_id}${i.item_price ? ` at ${i.item_price} ${i.currency ?? ""}`.trimEnd() : ""}`), m.order?.text].filter(Boolean).join("\n") };
  if (m.type === "contacts") return { kind: "text", body: (m.contacts ?? []).map((c: any) => `Contact: ${[c.name?.formatted_name, ...(c.phones ?? []).map((p: any) => p.phone ?? p.wa_id)].filter(Boolean).join(", ")}`).join("\n") };
  return { kind: "unsupported", body: "" };
}

/** Queues one webhook change. Each customer has their own line, so one problem or a big broadcast's delivery reports never hold up anyone else. */
export async function queueChange(db: Db, to: { workspaceId: string; numberId?: string }, value: any) {
  const { messages = [], statuses = [], ...rest } = value;
  for (const m of messages) await enqueue(db, "wa_change", { ...to, value: { ...rest, messages: [m] } }, { group: `in:${to.workspaceId}:${m.from_user_id ?? m.from ?? ""}`, priority: 20 });
  for (const status of statuses) await enqueue(db, "wa_status", { workspaceId: to.workspaceId, status }, { priority: 5 });
}
export async function processChange(p: { workspaceId: string; numberId?: string; value: any }) {
  const [ws] = await sql<Workspace[]>`select * from workspaces where id = ${p.workspaceId}`;
  if (!ws) return;
  const [line] = await sql<{ id: string }[]>`select id from numbers where workspace_id = ${ws.id} and ${p.numberId ? sql`id = ${p.numberId}` : sql`is_default`}`;
  if (!line) return;
  for (const m of p.value.messages ?? []) {
    const profile = (p.value.contacts ?? []).find((c: any) => (m.from_user_id && c.user_id === m.from_user_id) || (m.from && c.wa_id === m.from)) ?? {};
    await receive(ws, line.id, m, profile);
  }
  for (const s of p.value.statuses ?? []) {
    if (!(await applyStatus(ws.id, s))) await enqueue(sql, "wa_status", { workspaceId: ws.id, status: s }, { delayMs: 3000 });
  }
}

/** After this much quiet, a new message counts as a new conversation and goes back to the customer's owner. */
const QUIET_MS = 4 * 3600_000;

async function receive(ws: Workspace, numberId: string, m: any, profile: any) {
  if (m.type === "reaction") return;
  if (m.type === "system") {
    // The customer moved to a new number: keep their history on one record.
    const next = m.system?.wa_id;
    if (next && m.from) await sql`update contacts set wa_id = ${next} where workspace_id = ${ws.id} and wa_id = ${m.from}
      and not exists (select 1 from contacts where workspace_id = ${ws.id} and wa_id = ${next}) and not exists (select 1 from contact_ways where workspace_id = ${ws.id} and wa_id = ${next})`;
    if (next && m.from) await sql`update contact_ways set wa_id = ${next} where workspace_id = ${ws.id} and wa_id = ${m.from}
      and not exists (select 1 from contacts where workspace_id = ${ws.id} and wa_id = ${next}) and not exists (select 1 from contact_ways where workspace_id = ${ws.id} and wa_id = ${next})`;
    return;
  }
  const { kind, body, mediaId, mediaName, button } = readMessage(m), referral = readReferral(m);
  await sql.begin(async (tx) => {
    const { contact, created, way } = await matchContact(tx, ws.id, { waId: m.from, userId: m.from_user_id ?? profile.user_id, name: profile.profile?.name, username: profile.profile?.username }, "whatsapp");
    const before = await conversationFor(tx, ws.id, contact.id, numberId);
    const at = new Date(Math.min(Number(m.timestamp) * 1000 || Date.now(), Date.now()));
    const [msg] = await tx<{ id: string; seq: string }[]>`
      insert into messages (workspace_id, conversation_id, direction, sender, kind, body, media_name, wa_message_id, status, created_at)
      values (${ws.id}, ${before.id}, 'in', 'customer', ${kind}, ${body}, ${mediaName ?? null}, ${m.id}, 'received', ${at})
      on conflict (workspace_id, wa_message_id) do nothing returning id, seq`;
    if (!msg) return; // Meta redelivers webhooks; this one is already stored.
    const first = !before.last_inbound_at;
    const [conv] = await tx<(typeof before)[]>`update conversations set status = 'open', unread = unread + 1, last_message_at = now(), way_id = ${way},
        last_inbound_at = greatest(coalesce(last_inbound_at, ${at}), ${at}), preview = ${(body || `[${kind}]`).slice(0, 140)},
        ai_on = case when status = 'closed' then true else ai_on end, assignee_id = case when status = 'closed' then null else assignee_id end, needs_human = case when status = 'closed' then false else needs_human end
      where id = ${before.id} returning *`;
    if (mediaId) await enqueue(tx, "media", { messageId: msg.id, mediaId });
    if (created) await emit(tx, ws.id, "contact.created", { contact_id: contact.id, name: contact.name, phone: contact.wa_id });
    await emit(tx, ws.id, "message.received", { message_id: msg.id, conversation_id: conv.id, contact_id: contact.id, name: contact.name, phone: contact.wa_id, kind, text: body });
    await notify(tx, ws.id, conv.id);

    const word = body.trim().toLowerCase().replace(/[.!]+$/, "");
    // One person can be on two records, one by phone and one by hidden ID. Their choice counts for both.
    const choose = async (to: "opted_in" | "opted_out") => {
      const uid = m.from_user_id ?? profile.user_id ?? null;
      const told = await tx`select id from contacts where opt_in <> ${to} and workspace_id = ${ws.id} and (id = ${contact.id} or wa_id = ${m.from ?? null} or wa_user_id = ${uid})`;
      await tx`update contacts set opt_in = ${to}, opt_in_at = now(), opt_in_source = 'WhatsApp message' where workspace_id = ${ws.id} and (id = ${contact.id} or wa_id = ${m.from ?? null} or wa_user_id = ${uid})`;
      for (const t of told) await emitConsent(tx, ws.id, t.id);
      const numbers = [...new Set([m.from, contact.wa_id, ...(await tx`select wa_id from contact_ways where contact_id = ${contact.id}`).map((w) => w.wa_id)].filter(Boolean))] as string[];
      for (const n of numbers) await (to === "opted_out" ? tx`insert into stops (workspace_id, phone_hash) values (${ws.id}, encode(sha256(convert_to(${n}, 'UTF8')), 'hex')) on conflict do nothing` : tx`delete from stops where workspace_id = ${ws.id} and phone_hash = encode(sha256(convert_to(${n}, 'UTF8')), 'hex')`);
      // Nothing to answer, so a finished chat stays finished. Otherwise one campaign fills the inbox with STOPs.
      if (before.status === "closed") await tx`update conversations set status = 'closed', unread = 0 where id = ${conv.id}`;
    };
    if (STOP_WORDS.has(word)) {
      await choose('opted_out');
      await trySend(tx, { workspaceId: ws.id, conversationId: conv.id, sender: "bot" }, { kind: "text", body: "You won't receive promotional messages from us any more. Reply START to subscribe again." });
      return;
    }
    if (START_WORDS.has(word) && contact.opt_in !== "opted_in") {
      await choose('opted_in');
      await trySend(tx, { workspaceId: ws.id, conversationId: conv.id, sender: "bot" }, { kind: "text", body: "You're subscribed to updates. Reply STOP at any time to opt out." });
      return;
    }
    // The message is stored by now. If anything automatic fails, that part alone is undone and a person gets the chat.
    try { await tx.savepoint((sp) => react(sp)); } catch (e) {
      console.error("[inbound] automatic steps failed:", (e as Error).message);
      await startClock(tx, ws, conv.id, at);
      await handoff(tx, ws, conv, contact, "Something automatic failed, so a person should answer", "");
      await ensureHandler(tx, conv.id);
    }
    async function react(tx: Db): Promise<unknown> {
    if (referral) await saveReferral(tx, ws.id, contact.id, msg.id, referral);
    const answer = (await answerBooking(tx, ws, conv, contact, button, body)) || (await answerSolved(tx, ws, conv, contact, button, body));
    // A plain "yes" to a reminder shouldn't bring a finished chat back into everyone's list.
    if (answer === "settled" && before.status === "closed") await tx`update conversations set status = 'closed', unread = 0 where id = ${conv.id}`;
    if (answer) return;
    // Someone who comes back through a new ad is a new enquiry, unless a deal is already open.
    if ((first || referral) && ws.auto_create_deal) {
      const [st] = await tx`select id from stages where workspace_id = ${ws.id} and kind = 'open' and not exists (select 1 from deals d join stages s on s.id = d.stage_id where d.id in (select id from deals where contact_id = ${contact.id} union all select deal_id from deal_people where contact_id = ${contact.id}) ${referral ? tx`and s.kind = 'open'` : tx``}) order by position limit 1`;
      if (st) await createDeal(tx, { wsId: ws.id, contactId: contact.id, stageId: st.id, title: contact.name || contact.username || (contact.wa_id ? `Enquiry ending ${contact.wa_id.slice(-4)}` : "New enquiry") });
    }
    await startClock(tx, ws, conv.id, at, true);
    const fresh = before.status === "closed" || (!before.waiting_since && Date.now() - before.last_message_at.getTime() > QUIET_MS);
    // A person owns this chat now, so neither bot nor AI speaks. If theirs is away, the chat moves first and only the new person hears about it.
    // The owner is told every time. Someone who already has the chat gets no "waiting for you" alert, so they hear it here.
    const toPerson = async () => {
      await ensureHandler(tx, conv.id, fresh);
      const [now] = await tx`select assignee_id from conversations where id = ${conv.id}`;
      if (now.assignee_id && now.assignee_id === conv.assignee_id) await alertUsers(tx, ws.id, conv.id, [now.assignee_id], `${contact.name || "Customer"}: ${(body || kind).slice(0, 120)}`);
    };
    if (conv.needs_human || !conv.ai_on) { await toPerson(); return closedNote(tx, ws, conv, contact); }
    // Checked before any rule, lookup or AI call, so nothing automatic can answer an off-limits question.
    const topic = offLimits(await guardsFor(tx, ws.id), body, "asked");
    if (topic) {
      await tx`insert into ai_runs (workspace_id, conversation_id, engine, action, reason, asked_id) values (${ws.id}, ${conv.id}, 'topic-rule', 'handoff', ${`Off-limits topic: ${topic.name}`}, ${msg.id})`;
      return handoff(tx, ws, conv, contact, `Off-limits topic: ${topic.name}`, topic.reply || ws.handoff_message);
    }
    const handled = await runInbound(tx, ws, conv, contact, body, first, msg.id);
    // The short wait lets someone finish typing in several bubbles before the AI answers once.
    if (!handled && ws.ai_enabled) await enqueue(tx, "ai_reply", { workspaceId: ws.id, conversationId: conv.id, seq: msg.seq }, { delayMs: Number(process.env.AI_DELAY_MS ?? 2500), priority: 5 });
    if (!ws.ai_enabled) await toPerson();
    }
  });
}

const UUID = /^[0-9a-f-]{36}$/;
const RANK = ["queued", "sending", "sent", "delivered", "read"];
/** Statuses arrive out of order and are handled side by side, so the row is locked and a message only moves forward. Returns false when the message isn't known yet. */
export const applyStatus = (workspaceId: string, s: any): Promise<boolean> => sql.begin(async (tx) => {
  let [m] = await tx`select id, status, conversation_id from messages where workspace_id = ${workspaceId} and wa_message_id = ${s.id} for update`;
  // Meta took the message but its answer got lost on the way, so its number was never saved. The reference we sent along still tells us which one it is.
  if (!m && UUID.test(s.biz_opaque_callback_data ?? "")) {
    [m] = await tx`update messages set wa_message_id = ${s.id} where workspace_id = ${workspaceId} and id = ${s.biz_opaque_callback_data} and wa_message_id is null and direction = 'out' and (status = 'sending' or error like 'Delivery unknown%') returning id, status, conversation_id`;
    if (m?.status === "failed" && s.status !== "failed") { await tx`update messages set status = 'sent', error = null where id = ${m.id}`; m.status = "sent"; await arrived(tx, m.id); }
  }
  if (!m) return false;
  const ahead = s.status === "failed" ? !["delivered", "read"].includes(m.status) : m.status !== "failed" && RANK.indexOf(s.status) > RANK.indexOf(m.status);
  const err = s.errors?.[0];
  await tx`update messages set status = ${ahead ? s.status : m.status},
      error = ${ahead && err ? (err.error_data?.details ?? err.title ?? "Delivery failed") : tx`error`},
      billable = coalesce(${s.pricing?.billable ?? null}, billable), pricing_category = coalesce(${s.pricing?.category ?? null}, pricing_category)
    where id = ${m.id}`;
  if (err?.code === STOPPED) await stoppedMarketing(tx, workspaceId, (await tx`select contact_id from conversations where id = ${m.conversation_id}`)[0].contact_id);
  if (ahead && s.status === "failed") await undelivered(tx, m.id);
  else if (ahead && s.status !== "sent") await emitStatus(tx, m.id);
  await notify(tx, workspaceId, m.conversation_id);
  return true;
}) as Promise<boolean>;
export async function lateStatus(p: { workspaceId: string; status: any }) {
  if (!(await applyStatus(p.workspaceId, p.status))) throw new RetryLater("Message not recorded yet", 5000);
}

export async function fetchMedia(p: { messageId: string; mediaId: string }) {
  const [m] = await sql`select workspace_id, conversation_id from messages where id = ${p.messageId}`;
  if (!m) return;
  const [ws] = await sql<Workspace[]>`select * from workspaces where id = ${m.workspace_id}`;
  const { data, mime } = await downloadMedia(ws, p.mediaId);
  const file = await saveFile(ws.id, data);
  const kept = await sql`update messages set media_file = ${file}, media_mime = ${plainType(mime)} where id = ${p.messageId} and kind <> 'erased' returning id`;
  if (!kept.length) return void (await removeFile(file)); // The contact was deleted, or the message got too old, while this was downloading.
  await notify(sql, ws.id, m.conversation_id);
}
