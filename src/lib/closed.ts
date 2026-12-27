import type { Db } from "./db";
import type { Action, Automation, Contact, Conversation, Workspace } from "./types";
import { personalize, withinHours } from "./util";

/** One name for a whole evening, night and early morning, so "we're closed" is said once and not again after midnight. */
export const night = (ws: Pick<Workspace, "timezone">) => new Intl.DateTimeFormat("en-CA", { timeZone: ws.timezone }).format(new Date(Date.now() - 12 * 3600_000));
/** Silent where the group answers day and night, and while someone is working late in this chat. */
export const staffed = async (db: Db, v: Pick<Conversation, "id" | "team_id">) =>
  (await db`select 1 from teams where id = ${v.team_id} and clock = 'always' union all select 1 from messages where conversation_id = ${v.id} and direction = 'out' and sender = 'agent' and created_at > now() - interval '2 hours'`).length > 0;
/** The away rule and the parts of it that only say something. */
export async function awayRule(db: Db, wsId: string) {
  const [rule] = await db<Automation[]>`select * from automations where workspace_id = ${wsId} and enabled and trigger = 'outside_hours' order by created_at limit 1`;
  return { rule, actions: (rule?.actions as Action[] | undefined)?.filter((a) => a.type === "send_text" || a.type === "send_buttons") ?? [] };
}
const DEFAULT = /will reply here shortly/;
export const CLOSED = "Thanks for writing! We're closed right now. Your message is with our team, and someone will reply when we open.";
export type Say = { kind: "text"; body: string } | { kind: "interactive"; body: string; buttons: string[] };
/** Every wording handoffWords may choose at this moment. */
export async function handoffDrafts(db: Db, ws: Workspace): Promise<string[]> {
  if (!ws.handoff_message.trim()) return [];
  const away = withinHours(ws) ? [] : (await awayRule(db, ws.id)).actions.map((a) => (a as { text: string }).text);
  return [...new Set([ws.handoff_message, ...(away.length ? away : withinHours(ws) || !DEFAULT.test(ws.handoff_message) ? [] : [CLOSED])])];
}
/** What to tell someone who is passed to a person. At night nobody will be there "shortly", so the away message takes its place, once a night. */
export async function handoffWords(db: Db, ws: Workspace, v: Pick<Conversation, "id" | "team_id">, contact: Contact, say: string, theirs?: Map<string, string>): Promise<Say[]> {
  const put = (t: string) => theirs?.get(t) ?? t;
  if (!say.trim()) return [];
  if (say !== ws.handoff_message || withinHours(ws) || (await staffed(db, v))) return [{ kind: "text", body: put(say) }];
  const { rule, actions } = await awayRule(db, ws.id);
  if (!actions.length) return [{ kind: "text", body: put(DEFAULT.test(say) ? CLOSED : say) }];
  const [fresh] = await db`insert into automation_runs (automation_id, conversation_id, anchor) values (${rule.id}, ${v.id}, ${night(ws)}) on conflict do nothing returning 1`;
  return fresh ? actions.map((a): Say => a.type === "send_buttons" ? { kind: "interactive", body: personalize(put(a.text), contact), buttons: a.buttons } : { kind: "text", body: personalize(put((a as { text: string }).text), contact) }) : [];
}
