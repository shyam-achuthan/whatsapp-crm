"use server";
import { askLater } from "@/lib/solved";
import { z } from "zod";
import { openChat, seesContact, seesChat } from "@/lib/access";
import type { Ctx } from "@/lib/auth";
import { act, firstTime, str, uuid, type Result } from "@/lib/action";
import { sha256 } from "@/lib/crypto";
import type { Conversation } from "@/lib/types";
import { sql, type Db } from "@/lib/db";
import { closedWaiting, noReply, MAX_PROMISES, reopened, stopClock } from "@/lib/clock";
import { conversationFor, matchContact, pickNumber } from "@/lib/contacts";
import { notify } from "@/lib/events";
import { dealsFollow } from "@/lib/deals";
import { emitAssigned } from "@/lib/routing";
import { queueChange } from "@/lib/inbound";
import { logCall } from "@/lib/leads";
import { headerFile } from "@/lib/templates";
import { sendLater, takeOver } from "@/lib/later";
import { queueMessage, UserError } from "@/lib/outbound";
import { enqueue } from "@/lib/queue";
import { MAX_UPLOAD, saveFile } from "@/lib/storage";
import type { Template } from "@/lib/types";
import { nextMorning, normalizePhone, windowOpen, isHolding } from "@/lib/util";

const conv = (c: Ctx, id: string) => openChat(c, uuid(id));
/** Someone, or the AI, answered after this one was begun. Two different answers would confuse the customer, so the writer decides. */
async function answered(tx: Db, chat: string, since: string, me: string) {
  // Two people pressing Send together go through here one after the other, so the second one is asked.
  await tx`select 1 from conversations where id = ${chat} for update`;
  if (!/^\d{1,18}$/.test(since)) return null;
  const [n] = await tx`select m.seq::text as seq, m.body, m.kind, case when m.sender = 'ai' then 'The AI' else coalesce(u.name, 'A colleague') end as name from messages m left join users u on u.id = m.author_id where m.conversation_id = ${chat} and m.direction = 'out' and m.sender in ('agent','ai') and m.status not in ('failed','canceled') and m.seq > ${since} and m.author_id is distinct from ${me} order by m.seq desc limit 1`;
  return n ? { name: n.name as string, seq: n.seq as string, body: (n.body || n.kind) as string } : null;
}
/** The last customer message that was on the writer's screen. */
const seen = (f: FormData) => { const s = str(f, "heard"); return /^\d{1,18}$/.test(s) ? s : undefined; };
const stillUnread = (tx: Db, id: string, heard: string) => tx`update conversations set unread = (select count(*) from messages where conversation_id = ${id} and direction = 'in' and seq > ${heard}) where id = ${id}`;
export async function sendReply(_: Result, f: FormData) {
  return act("agent", async (c0) => {
    const { ws, user } = c0, v = await conv(c0, str(f, "conversation"));
    const since = str(f, "seen"), body = str(f, "body"), sent = str(f, "key").slice(0, 80), heard = seen(f);
    return sql.begin(async (tx): Promise<{ ok: string; data?: any }> => {
    const n = f.get("note") !== "1" && (await answered(tx, v.id, since, user.id));
    if (n) return { ok: "", data: { newer: n } };
    // The screen sends the same key again after a lost connection, so the customer never gets it twice.
    if (sent) {
      const x = f.get("file"), key = `reply:${user.id}:${v.id}:${sent}:${sha256(`${body}|${x instanceof File ? `${x.name}|${x.size}` : ""}`)}`;
      if (!(await tx`insert into once (key) values (${key}) on conflict do nothing returning 1`).length) return { ok: "That was already sent" };
    }
    if (f.get("note") === "1") {
      if (!body) throw new UserError("Write a note first.");
      await tx`insert into messages (workspace_id, conversation_id, direction, sender, author_id, body, status) values (${ws.id}, ${v.id}, 'note', 'agent', ${user.id}, ${body.slice(0, 4000)}, 'received')`;
      await notify(tx, ws.id, v.id);
      return { ok: "" };
    }
    const raw = str(f, "promise"), exact = raw.startsWith("at:") ? new Date(raw.slice(3)) : null, p = exact ? "at" : z.enum(["", "30", "60", "180", "morning"]).parse(raw);
    if (exact) {
      if (!(+exact > Date.now() + 5 * 60_000)) throw new UserError("Choose a time at least 5 minutes from now.");
    }
    const until = !p ? undefined : exact ?? (p === "morning" ? nextMorning(ws) : new Date(Date.now() + Number(p) * 60_000));
    if (until) {
      if (!windowOpen(v.last_inbound_at, +until)) throw new UserError("By then WhatsApp only allows templates, because it's more than 24 hours after they last wrote. Choose an earlier time.");
    }
    if (p && v.promises >= MAX_PROMISES) throw new UserError("This customer has already been asked to wait twice. Answer now, or hand the chat over.");
    // It stops the clock, and managers see it under "Worth a look".
    const final = !until && f.get("final") === "1" && !!v.waiting_since && !(f.get("file") instanceof File) && isHolding(body);
    if (final) await tx`insert into conversation_events (workspace_id, conversation_id, kind, by_user) values (${ws.id}, ${v.id}, 'called_answer', ${user.id})`;
    const base = { workspaceId: ws.id, conversationId: v.id, sender: "agent" as const, authorId: user.id, ...(until && { promise: until }), ...(heard && { heard }), ...(final && { final }) };
    const file = f.get("file"), at = str(f, "at");
    if (at) {
      if (file instanceof File && file.size) throw new UserError("Files can't be scheduled. Send it now, or schedule the text only.");
      await sendLater(tx, ws, v, user.id, new Date(at), { body });
      return { ok: "Scheduled" };
    }
    if (file instanceof File && file.size) {
      if (file.size > MAX_UPLOAD) throw new UserError("Files can be up to 16 MB.");
      const kind = /^image\/(jpeg|png)$/.test(file.type) ? "image" : /^video\/(mp4|3gpp)$/.test(file.type) ? "video" : /^audio\/(aac|mp4|mpeg|amr|ogg)$/.test(file.type) ? "audio" : "document";
      if (kind === "image" && file.size > 5 * 1024 * 1024) throw new UserError("WhatsApp images can be up to 5 MB.");
      const saved = await saveFile(ws.id, new Uint8Array(await file.arrayBuffer()));
      // WhatsApp has no text under a sound, so the words go first as their own message.
      if (kind === "audio" && body) await queueMessage(tx, base, { kind: "text", body });
      await queueMessage(tx, kind === "audio" && body ? { ...base, promise: undefined, aside: !!until } : base, { kind, body: kind === "audio" ? "" : body, file: saved, mime: file.type || "application/octet-stream", name: file.name.slice(0, 200) });
    } else await queueMessage(tx, base, { kind: "text", body });
    await takeOver(tx, v.id, user.id);
    if (heard) await stillUnread(tx, v.id, heard);
    return { ok: "" };
    });
  });
}
export async function sendTemplate(_: Result, f: FormData) {
  return act("agent", async (c0) => {
    const { ws, user } = c0, v = await conv(c0, str(f, "conversation"));
    const [t] = await sql<Template[]>`select * from templates where id = ${uuid(str(f, "template"))} and workspace_id = ${ws.id}`;
    if (!t) throw new UserError("Template not found.");
    const [c] = await sql`select opt_in from contacts where id = ${v.contact_id}`;
    if (t.category === "MARKETING" && c.opt_in !== "opted_in") throw new UserError("Marketing templates can only go to opted-in contacts.");
    return sql.begin(async (tx): Promise<{ ok: string; data?: any }> => {
    const n = !str(f, "at") && (await answered(tx, v.id, str(f, "seen"), user.id));
    if (n) return { ok: "", data: { newer: n } };
    if (!(await firstTime(tx, user.id, "template", f))) return { ok: "That was already sent" };
    const media = await headerFile(ws.id, t, f.get("file"));
    if (str(f, "at")) { await sendLater(tx, ws, v, user.id, new Date(str(f, "at")), { template: t, variables: f.getAll("var").map(String), media, evenSo: f.get("even_so") === "1" }); return { ok: "Scheduled" }; }
    await queueMessage(tx, { workspaceId: ws.id, conversationId: v.id, sender: "agent", authorId: user.id, ...(seen(f) && { heard: seen(f) }) }, { kind: "template", template: t, variables: f.getAll("var").map(String), media });
    await takeOver(tx, v.id, user.id);
    if (seen(f)) await stillUnread(tx, v.id, seen(f)!);
    return { ok: "Template queued" };
    });
  });
}
export async function recordCall(id: string, result: string) {
  return act("agent", async (c) => {
    const v = await conv(c, id), r = z.enum(["talked", "none", "wrong"]).parse(result);
    await sql.begin((tx) => logCall(tx, c.ws, v, c.user.id, r));
    return { ok: r === "talked" ? "Call recorded" : r === "wrong" ? "Marked as a wrong number and closed" : v.waiting_since && v.promises < MAX_PROMISES ? "Try again within 2 hours" : "Call recorded" };
  });
}
export async function setAi(id: string, on: boolean) {
  return act("agent", async (c0) => {
    const { ws } = c0, v = await conv(c0, id);
    // Someone may be waiting right now. The AI looks at it at once, and answers or hands it back. If it can't, the person who had it keeps it.
    const [last] = on && ws.ai_enabled && v.waiting_since ? await sql`select seq, direction from messages where conversation_id = ${v.id} and direction <> 'note' order by seq desc limit 1` : [];
    const takes = last?.direction === "in", keeps = !!v.waiting_since && !takes;
    await sql`update conversations set ai_on = ${on}, needs_human = case when ${on && !keeps} then false else needs_human or waiting_since is not null end, handoff_reason = case when ${on && !keeps} then null else handoff_reason end where id = ${v.id}`;
    if (takes) await enqueue(sql, "ai_reply", { workspaceId: v.workspace_id, conversationId: v.id, seq: last.seq }, { priority: 5 });
    await notify(sql, ws.id, v.id);
    return { ok: on ? "AI replies are on for this chat" : "AI replies are off for this chat" };
  });
}
export async function setStatus(id: string, status: "open" | "closed", lastRead?: string) {
  return act("agent", async (c0) => {
    const { ws, user } = c0, seen = await conv(c0, id);
    z.enum(["open", "closed"]).parse(status);
    const v = await sql.begin(async (tx) => {
      // Locked, so a message arriving at this moment is either seen here or opens the chat again.
      const [v] = await tx<Conversation[]>`select * from conversations where id = ${seen.id} for update`;
      if (status === "closed" && /^\d{1,18}$/.test(lastRead ?? "")) {
        const [n] = await tx`select body, kind from messages where conversation_id = ${v.id} and direction = 'in' and seq > ${lastRead!} order by seq desc limit 1`;
        if (n) throw new UserError(`They just wrote "${(n.body || n.kind).slice(0, 80)}". The chat stays open.`);
      }
      await tx`update conversations set status = ${status}, needs_human = false, unread = 0 where id = ${v.id}`;
      if (status === "closed") { if (v.status === "open" && !v.waiting_since && (await tx`select 1 from teams where id = ${v.team_id} and ask_solved`).length) await askLater(tx, ws.id, v.id); await closedWaiting(tx, ws, v, user.id); await stopClock(tx, v.id); }
      else if (v.status === "closed") await reopened(tx, ws, v.id);
      return v;
    });
    await notify(sql, ws.id, v.id);
    return { ok: status === "closed" ? "Chat closed" : "Chat reopened" };
  });
}
/** "Ok, thank you" needs no answer. The clock stops, the chat stays open, and who decided it is written down. */
export async function needsNoReply(id: string, lastRead?: string) {
  return act("agent", async (c) => {
    const seen = await conv(c, id);
    await sql.begin((tx) => noReply(tx, c.ws, seen.id, c.user.id, lastRead));
    await notify(sql, c.ws.id, seen.id);
    return { ok: "The clock has stopped" };
  });
}
export async function needsReplyAfterAll(id: string) {
  return act("agent", async (c) => {
    const seen = await conv(c, id), back = await sql.begin(async (tx) => { await tx`select 1 from conversations where id = ${seen.id} for update`; return reopened(tx, c.ws, seen.id, "no_reply"); });
    if (!back) throw new UserError("They already have an answer, or they've written again since.");
    await notify(sql, c.ws.id, seen.id);
    return { ok: "They're waiting again, from when they first wrote" };
  });
}
/** Someone looking over a colleague's shoulder doesn't mark their chat as read. */
export async function markRead(id: string) {
  return act("agent", async (c) => { const v = await conv(c, id); await sql`update conversations set unread = 0 where id = ${v.id} and (assignee_id is null or assignee_id = ${c.user.id})`; return { ok: "" }; });
}
export async function startChat(contactId: string) {
  return act("agent", async (c0) => {
    const { ws, user } = c0, [c] = await sql`select c.id from contacts c where c.id = ${uuid(contactId)} and c.workspace_id = ${ws.id} and ${seesContact(c0)}`;
    if (!c) throw new UserError("Contact not found.");
    const v = await conversationFor(sql, ws.id, c.id, await pickNumber(sql, ws.id, c.id, user.id, seesChat(c0) as any));
    // Whoever starts talking to a customer nobody has yet keeps them, so a new chat never vanishes from their own list.
    const mine = await sql`update conversations v set assignee_id = m.user_id, owner_id = m.user_id from memberships m where v.id = ${v.id} and v.owner_id is null and v.assignee_id is null and m.workspace_id = v.workspace_id and m.user_id = ${user.id} returning v.id`;
    if (mine.length) { await dealsFollow(sql, c.id, user.id, null); await emitAssigned(sql, v.id, "started"); }
    return { data: v.id };
  });
}
/** Feeds a pretend customer message through the same processing as a real Meta webhook. */
export async function simulate(_: Result, f: FormData) {
  return act("agent", async ({ ws }) => {
    if (ws.wa_mode !== "simulator") throw new UserError("The simulator is off because WhatsApp is connected.");
    const phone = normalizePhone(str(f, "phone"), ws.dial_code);
    const body = str(f, "body");
    if (!phone) throw new UserError("Enter a phone number with country code.");
    if (!body) throw new UserError("Write a message first.");
    const line = str(f, "number") ? uuid(str(f, "number")) : await pickNumber(sql, ws.id);
    const value = {
      contacts: [{ profile: { name: str(f, "name").slice(0, 100) }, wa_id: phone }],
      messages: [{ from: phone, id: `sim.in.${crypto.randomUUID()}`, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: body.slice(0, 4096) } }],
    };
    // Resolved here so the inbox can open the chat straight away.
    const id = await sql.begin(async (tx) => {
      const { contact } = await matchContact(tx, ws.id, { waId: phone, name: str(f, "name").slice(0, 100) }, "simulator");
      const v = await conversationFor(tx, ws.id, contact.id, line);
      if (!v) throw new UserError("Choose one of your numbers.");
      await enqueue(tx, "wa_change", { workspaceId: ws.id, numberId: line, value }, { group: `in:${ws.id}`, priority: 20 });
      return v.id;
    });
    return { ok: "", data: id };
  });
}
/** Cancels a scheduled message, or clears one that wasn't sent. */
export async function dropLater(id: string) {
  return act("agent", async (c) => {
    const [l] = await sql`select conversation_id from later_messages where id = ${uuid(id)} and workspace_id = ${c.ws.id}`;
    if (!l) throw new UserError("That message no longer exists.");
    await conv(c, l.conversation_id);
    const r = await sql`update later_messages set status = 'canceled' where id = ${id} and status in ('waiting','held')`;
    if (!r.count) throw new UserError("It was already sent.");
    await notify(sql, c.ws.id, l.conversation_id);
    return { ok: "Removed" };
  });
}
/** What was said in a voice note, typed by someone who listened to it. */
export async function saveTranscript(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const v = await conv(c, str(f, "conversation")), text = str(f, "text").slice(0, 4000);
    const [m] = await sql`update messages set transcript = ${text || null} where id = ${uuid(str(f, "message"))} and conversation_id = ${v.id} and kind = 'audio' returning id`;
    if (!m) throw new UserError("That voice note no longer exists.");
    await notify(sql, c.ws.id, v.id);
    return { ok: "Saved. You can find it with search." };
  });
}
/** One reason per closed chat. Choosing another replaces it, and tapping the same one again takes it off. */
export async function setReason(id: string, reason: string) {
  return act("agent", async (c) => {
    const v = await conv(c, id), { ws, user } = c;
    if (!ws.reasons.includes(reason)) throw new UserError("That choice was removed in Settings, Business.");
    await sql.begin(async (tx) => {
      await tx`select 1 from conversations where id = ${v.id} for update`;
      // Everything since the customer last wrote is about the same closing.
      const old = await tx`delete from chat_reasons where conversation_id = ${v.id} and at > coalesce(${v.last_inbound_at}::timestamptz, now() - interval '1 day') returning reason`;
      if (!old.some((o) => o.reason === reason)) await tx`insert into chat_reasons (workspace_id, conversation_id, contact_id, team_id, by_user, reason) values (${ws.id}, ${v.id}, ${v.contact_id}, ${v.team_id}, ${user.id}, ${reason})`;
      await notify(tx, ws.id, v.id);
    });
    return { ok: "" };
  });
}
