import { daytime } from "./bookings";
import { sql, type Db } from "./db";
import { handoff } from "./handoff";
import { trySend } from "./outbound";
import { enqueue } from "./queue";
import type { Contact, Conversation, Workspace } from "./types";
import { zoneFor } from "./zones";

export const SOLVED_TEXT = "Was this solved for you?";
/** Long enough to undo a chat closed by mistake. */
const WAIT_MS = 2 * 60_000;
export const askLater = (db: Db, wsId: string, convId: string) => enqueue(db, "ask_solved", { workspaceId: wsId, conversationId: convId }, { delayMs: WAIT_MS });

/** Asks once, after a person helped, while it costs nothing and by day. At most once a week, so regular customers aren't pestered. */
export const askSolved = ({ workspaceId, conversationId }: { workspaceId: string; conversationId: string }) => sql.begin(async (tx) => {
  const [v] = await tx<Conversation[]>`select v.* from conversations v join teams t on t.id = v.team_id join contacts c on c.id = v.contact_id where v.id = ${conversationId} and v.workspace_id = ${workspaceId} and v.status = 'closed' and t.ask_solved and c.opt_in <> 'opted_out'
    and not exists (select 1 from solved s where s.conversation_id = v.id and s.asked_at > now() - interval '7 days')
    -- Two questions at once, and a yes to the visit would be taken as a yes to this.
    and not exists (select 1 from bookings b where b.contact_id = v.contact_id and b.status = 'waiting' and b.asked_at is not null and (b.at is null or b.at > now()))
    and exists (select 1 from messages m where m.conversation_id = v.id and m.direction = 'out' and m.sender = 'agent' and m.status <> 'failed' and m.created_at > now() - interval '1 day') for update of v`;
  if (!v) return false;
  const now = new Date();
  if (+daytime(await zoneFor(tx, v.contact_id), now, 1) !== +now) return false;
  const [s] = await tx`insert into solved (workspace_id, conversation_id, team_id) values (${workspaceId}, ${v.id}, ${v.team_id}) returning id`;
  const id = await trySend(tx, { workspaceId, conversationId: v.id, sender: "bot" }, { kind: "interactive", body: SOLVED_TEXT, buttons: ["Yes", "No"], ids: [`ok:${s.id}:yes`, `ok:${s.id}:no`] });
  if (!id) { await tx`delete from solved where id = ${s.id}`; return false; }
  await tx`update solved set message_id = ${id} where id = ${s.id}`;
  return true;
});

/** A tap, or a plain yes or no typed right after the question. Yes leaves the chat closed. No brings it back to its owner. */
export async function answerSolved(db: Db, ws: Workspace, conv: Conversation, contact: Contact, button: string | undefined, body: string): Promise<false | "settled" | "person"> {
  const tap = button?.match(/^ok:([0-9a-f-]{36}):(yes|no)$/), word = body.trim().match(/^(yes|no)\b[\s,.!]*(?:thanks|thank you)?[\s.!]*$/i)?.[1].toLowerCase();
  if (!tap && !word) return false;
  const [s] = await db`select s.id, s.yes from solved s where s.conversation_id = ${conv.id} and ${tap ? db`s.id = ${tap[1]}` : db`s.answered_at is null and s.message_id = (select id from messages where conversation_id = ${conv.id} and direction = 'out' order by seq desc limit 1)`} for update`;
  if (!s) return false;
  const yes = (tap?.[2] ?? word) === "yes";
  await db`update solved set yes = ${yes}, answered_at = now() where id = ${s.id}`;
  // Tapping yes on an old question while something new is waiting must not hide the new thing.
  if (yes) return conv.needs_human || conv.waiting_since ? "person" : "settled";
  await handoff(db, ws, conv, contact, "Says it isn't solved yet");
  return "person";
}
