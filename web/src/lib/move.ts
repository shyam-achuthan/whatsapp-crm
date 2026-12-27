import { emitAssigned } from "./routing";
import type { Sql } from "postgres";
import { stopClock } from "./clock";
import { conversationFor } from "./contacts";
import type { Db } from "./db";
import { queueMessage, UserError } from "./outbound";
import type { Contact, Conversation, PhoneLine, Template } from "./types";
import { personalize } from "./util";

/** The same customer's chat on another number, with the same owner, handler and clock. */
export async function continueOn(tx: Db, v: Conversation, to: PhoneLine, by: string) {
  const ws = { id: v.workspace_id }, user = { id: by };
  const n = await conversationFor(tx, ws.id, v.contact_id, to.id);
  await tx`update conversations set owner_id = coalesce(${v.owner_id}, owner_id), assignee_id = ${v.assignee_id ?? user.id}, team_id = ${v.team_id}, ai_on = false, status = 'open' where id = ${n.id}`;
  // The customer waits once, in the chat that can still reach them, from when they first asked.
  if (v.waiting_since && (!n.waiting_since || v.waiting_since < n.waiting_since)) await tx`update conversations n set waiting_since = o.waiting_since, target_at = o.target_at, due_at = o.due_at, warn_at = o.warn_at, escalated_at = o.escalated_at, missed_by = o.missed_by, misses = o.misses, late = o.late, promises = o.promises, promised = o.promised, needs_human = true, handoff_reason = coalesce(o.handoff_reason, 'Moved from another number') from conversations o where n.id = ${n.id} and o.id = ${v.id}`;
  if (v.waiting_since) await stopClock(tx, v.id);
  await tx`update conversations set needs_human = false, handoff_reason = null where id = ${v.id}`; // Nobody should look for them here any more.
  await tx`insert into conversation_events (workspace_id, conversation_id, kind, by_user, note) values (${ws.id}, ${n.id}, 'switched', ${user.id}, ${to.label}), (${ws.id}, ${v.id}, 'switched', ${user.id}, ${to.label})`;
  await emitAssigned(tx, n.id, "moved");
  return n.id;
}
/** Everyone waiting on one number, moved to another. One that fails doesn't stop the rest. */
export async function moveAll(db: Sql, wsId: string, from: string, to: PhoneLine, t: Template, vars: string[], by: string) {
  const waiting = await db<Conversation[]>`select v.* from conversations v join contacts c on c.id = v.contact_id where v.workspace_id = ${wsId} and v.number_id = ${from} and v.status = 'open' and v.waiting_since is not null and c.opt_in <> 'opted_out' order by v.waiting_since limit 500`;
  let moved = 0, failed = 0;
  for (const { id } of waiting) try {
    await db.begin(async (tx) => {
      const [v] = await tx<Conversation[]>`select * from conversations where id = ${id} and waiting_since is not null for update`;
      if (!v) return;
      const [p] = await tx<Contact[]>`select * from contacts where id = ${v.contact_id}`, next = await continueOn(tx, v, to, by);
      // Sent as automatic, so it doesn't count as the answer they are waiting for.
      await queueMessage(tx, { workspaceId: wsId, conversationId: next, sender: "bot" }, { kind: "template", template: t, variables: vars.map((x) => personalize(x, p)) });
      moved++;
    });
  } catch (e) { failed++; if (!(e instanceof UserError)) console.error("[move waiting]", id, (e as Error).message); }
  return { moved, failed };
}
