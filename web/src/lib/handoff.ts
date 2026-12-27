import { startClock } from "./clock";
import { handoffWords } from "./closed";
import type { Db } from "./db";
import { alertUsers, notify } from "./events";
import { trySend } from "./outbound";
import { emit } from "./outgoing-webhooks";
import { ensureHandler, fairTurn } from "./routing";
import type { Contact, Conversation, Workspace } from "./types";

/** Turns AI off for the chat, flags it for the team, and tells the customer once. */
export async function handoff(db: Db, ws: Workspace, conv: Pick<Conversation, "id">, contact: Contact, reason: string, say = ws.handoff_message, theirs?: Map<string, string>) {
  const [changed] = await db`update conversations set ai_on = false, needs_human = true, handoff_reason = ${reason.slice(0, 300)}
    where id = ${conv.id} and not needs_human returning id, assignee_id, team_id`;
  if (!changed) return;
  await startClock(db, ws, conv.id);
  for (const m of await handoffWords(db, ws, changed as Pick<Conversation, "id" | "team_id">, contact, say, theirs)) await trySend(db, { workspaceId: ws.id, conversationId: conv.id, sender: "bot" }, m);
  await emit(db, ws.id, "conversation.handoff", { conversation_id: conv.id, contact_id: contact.id, name: contact.name, phone: contact.wa_id, reason });
  await ensureHandler(db, conv.id);
  const [now] = await db`select assignee_id from conversations where id = ${conv.id}`;
  // The AI may have used up part of the time.
  if (now.assignee_id && now.assignee_id === changed.assignee_id) await fairTurn(db, conv.id, now.assignee_id);
  if (now.assignee_id && now.assignee_id === changed.assignee_id) await alertUsers(db, ws.id, conv.id, [now.assignee_id], `${contact.name || "A customer"} needs you: ${reason.slice(0, 120)}`);
  await notify(db, ws.id, conv.id);
}
