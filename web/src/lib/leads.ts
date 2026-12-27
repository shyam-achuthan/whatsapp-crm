import { addWorkingMins } from "./util";
import { answered, MAX_PROMISES, startClock, stopClock } from "./clock";
import { conversationFor, pickNumber } from "./contacts";
import type { Db } from "./db";
import { createDeal } from "./deals";
import { alertUsers, notify } from "./events";
import { takeOver } from "./later";
import { lineOf } from "./integrate";
import { UserError } from "./outbound";
import { ensureHandler } from "./routing";
import type { Contact, Conversation, Workspace } from "./types";

export interface Lead { source: string; message?: string; number?: string }
/**
 * An enquiry from a portal or web form. It gets a person and a reply clock like a WhatsApp message would.
 * It isn't permission for marketing, and nothing is sent to the customer automatically.
 */
export async function takeLead(db: Db, ws: Workspace, contact: Contact, lead: Lead) {
  const source = lead.source.trim().slice(0, 80);
  let line = await pickNumber(db, ws.id, contact.id);
  if (lead.number) {
    line = await lineOf(db, ws, lead.number);
  }
  // Portals and automations often send the same enquiry twice. The second one changes nothing. Without a message there's less to compare, so only a quick repeat counts as the same one.
  const [same] = await db`select e.conversation_id as id from conversation_events e join conversations v on v.id = e.conversation_id where v.contact_id = ${contact.id} and e.kind = 'lead' and e.note = ${source} and e.at > now() - interval '24 hours'
    and (${!lead.message?.trim()} and e.at > now() - interval '1 hour' or exists (select 1 from messages m where m.conversation_id = v.id and m.sender = 'api' and m.direction = 'note' and m.body = ${lead.message?.trim().slice(0, 4000) ?? ""} and m.created_at > now() - interval '24 hours')) limit 1`;
  if (same) return same.id as string;
  const before = await conversationFor(db, ws.id, contact.id, line);
  await db`update contacts set lead_at = now(), lead_source = case when lead_source = '' then ${source} else lead_source end where id = ${contact.id}`;
  if (lead.message?.trim()) await db`insert into messages (workspace_id, conversation_id, direction, sender, body, status) values (${ws.id}, ${before.id}, 'note', 'api', ${lead.message.trim().slice(0, 4000)}, 'received')`;
  await db`insert into conversation_events (workspace_id, conversation_id, kind, note) values (${ws.id}, ${before.id}, 'lead', ${source})`;
  if (ws.auto_create_deal) {
    const [st] = await db`select id from stages where workspace_id = ${ws.id} and kind = 'open' and not exists (select 1 from deals d join stages s on s.id = d.stage_id where d.id in (select id from deals where contact_id = ${contact.id} union all select deal_id from deal_people where contact_id = ${contact.id}) and s.kind = 'open') order by position limit 1`;
    if (st) { const d = await createDeal(db, { wsId: ws.id, contactId: contact.id, stageId: st.id, title: contact.name || `Enquiry ending ${contact.wa_id?.slice(-4)}` }); await db`update deals set source = ${source} where id = ${d.id}`; }
  }
  await db`update conversations set status = 'open', needs_human = true, handoff_reason = ${`New enquiry from ${source}`}, unread = unread + 1, last_message_at = now(), preview = ${`Enquiry from ${source}${lead.message ? `: ${lead.message.trim()}` : ""}`.slice(0, 200)} where id = ${before.id}`;
  await startClock(db, ws, before.id);
  await ensureHandler(db, before.id, before.status === "closed" || !before.waiting_since);
  const [v] = await db<Conversation[]>`select * from conversations where id = ${before.id}`;
  // A newly chosen person has just been told. Someone who already had the chat hasn't.
  if (v.assignee_id && v.assignee_id === before.assignee_id) await alertUsers(db, ws.id, v.id, [v.assignee_id], `${contact.name || "Someone"} enquired through ${source}`);
  await notify(db, ws.id, v.id);
  return v.id;
}

export type CallResult = "talked" | "none" | "wrong";
/** Records a phone call. Talking answers the customer. No answer gives two more working hours to try again. A wrong number is nobody's fault. */
export async function logCall(db: Db, ws: Workspace, v: Conversation, by: string, result: CallResult) {
  if (result === "wrong" && v.last_inbound_at) throw new UserError("They've written from this number, so it can't be wrong.");
  await db`insert into conversation_events (workspace_id, conversation_id, kind, by_user) values (${ws.id}, ${v.id}, ${`call_${result}`}, ${by})`;
  if (result === "wrong") {
    if (v.waiting_since && (v.late || v.target_at! < new Date())) await db`insert into waits (workspace_id, conversation_id, team_id, owner_id, sender, waiting_since, answered_at, work_secs, met, missed_by) values (${ws.id}, ${v.id}, ${v.team_id}, ${v.owner_id}, 'closed', ${v.waiting_since}, now(), 0, false, ${v.misses})`; // The number was wrong, but nobody tried it in time.
    await stopClock(db, v.id);
    await db`update conversations set status = 'closed', needs_human = false, handoff_reason = null, unread = 0 where id = ${v.id}`;
  } else {
    const [t] = await db`select clock from teams where id = ${v.team_id}`, again = result === "none" && v.promises < MAX_PROMISES;
    await answered(db, v.id, "agent", by, again ? { until: addWorkingMins(ws, new Date(), 120, t.clock === "always"), call: true } : undefined, "call");
    await takeOver(db, v.id, by);
  }
  await notify(db, ws.id, v.id);
}
