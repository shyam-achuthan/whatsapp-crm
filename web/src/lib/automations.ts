import { sql, type Db } from "./db";
import { notify } from "./events";
import { awayRule, night, staffed } from "./closed";
import { handoff } from "./handoff";
import { trySend, UserError } from "./outbound";
import type { Action, Automation, Contact, Conversation, Template, Workspace } from "./types";
import { personalize, withinHours } from "./util";
import { theirZone } from "./zones";

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
/** Whole-word match, so "hi" does not fire on "this". */
export const keywordHit = (text: string, keywords: string[]) => keywords.some((k) => norm(k) && ` ${norm(text)} `.includes(` ${norm(k)} `));

/** Returns true when an automation sent a reply, so the AI stays quiet for this message. */
export async function runInbound(db: Db, ws: Workspace, conv: Conversation, contact: Contact, text: string, first: boolean, messageId: string): Promise<boolean> {
  const rules = await db<Automation[]>`select * from automations where workspace_id = ${ws.id} and enabled and trigger <> 'no_reply' order by created_at`;
  const pick = (t: string, ok: (a: Automation) => boolean = () => true) => rules.find((a) => a.trigger === t && ok(a));
  // The most specific rule wins, and only one runs, so a customer never gets a burst of bot replies.
  // An answer such as "rent up to 25k" often holds the same word again. Each rule speaks once a day per chat, then the AI or a person carries on. Rules that fetch a person always run.
  const said = new Set((await db`select distinct automation_id as id from automation_runs where conversation_id = ${conv.id} and created_at > now() - interval '24 hours'`).map((r) => r.id as string));
  const keyword = pick("keyword", (a) => keywordHit(text, a.keywords) && (!said.has(a.id) || a.actions.some((x) => x.type === "handoff")));
  // With AI on, customers get real answers around the clock, so the away message only covers AI-off workspaces.
  const away = ws.ai_enabled || withinHours(ws) ? undefined : pick("outside_hours");
  const rule = keyword ?? (first ? pick("first_message") : undefined) ?? away;
  if (!rule) return false;
  // An away message goes out once per day per chat; other rules once per message.
  const anchor = rule === away ? night(ws) : messageId;
  return runRule(db, ws, conv, contact, rule, anchor);
}

/** The away message for someone whose chat is with a person. It doesn't answer them, so the clock and the person stay as they are. */
export async function closedNote(db: Db, ws: Workspace, conv: Conversation, contact: Contact) {
  if (withinHours(ws) || conv.promised) return;
  const { rule, actions } = await awayRule(db, ws.id);
  if (!actions.length || (await staffed(db, conv))) return;
  // The list keeps showing what the customer wrote.
  if (await runRule(db, ws, conv, contact, { ...rule, actions }, night(ws))) await db`update conversations set preview = ${conv.preview} where id = ${conv.id}`;
}

async function runRule(db: Db, ws: Workspace, conv: Conversation, contact: Contact, rule: Automation, anchor: string): Promise<boolean> {
  const [fresh] = await db`insert into automation_runs (automation_id, conversation_id, anchor) values (${rule.id}, ${conv.id}, ${anchor}) on conflict do nothing returning 1`;
  if (!fresh) return false;
  let replied = false, tagged = false;
  const base = { workspaceId: ws.id, conversationId: conv.id, sender: "bot" as const };
  for (const a of rule.actions as Action[]) {
    if (a.type === "send_text") replied = !!(await trySend(db, base, { kind: "text", body: personalize(a.text, contact) })) || replied;
    else if (a.type === "send_buttons") replied = !!(await trySend(db, base, { kind: "interactive", body: personalize(a.text, contact), buttons: a.buttons })) || replied;
    else if (a.type === "send_template") {
      const [t] = await db<Template[]>`select * from templates where id = ${a.template_id} and workspace_id = ${ws.id}`;
      if (t) replied = !!(await trySend(db, base, { kind: "template", template: t, variables: a.variables.map((v) => personalize(v, contact)) })) || replied;
    } else if (a.type === "add_tag") tagged = !!(await db`update contacts set tags = array_append(tags, ${a.tag}) where id = ${contact.id} and not ${a.tag} = any(tags)`).count || tagged;
    else if (a.type === "handoff") { await handoff(db, ws, conv, contact, `Rule: ${rule.name}`); replied = true; }
  }
  // The results only count a rule that did something. A closed reply window can leave it with nothing sent.
  if (!replied && !tagged) await db`update automation_runs set did = false where automation_id = ${rule.id} and conversation_id = ${conv.id} and anchor = ${anchor}`;
  await notify(db, ws.id, conv.id);
  return replied;
}

/** Finds chats where we spoke last and the customer went quiet, and follows up once per silence. One that falls due at night waits for the morning. */
export async function sweepNoReply() {
  const due = await sql<{ automation_id: string; conversation_id: string; anchor: string }[]>`
    select a.id as automation_id, v.id as conversation_id, m.id as anchor
    from automations a join conversations v on v.workspace_id = a.workspace_id join workspaces w on w.id = a.workspace_id join contacts c on c.id = v.contact_id
    join lateral (select id, direction, created_at, sender from messages where conversation_id = v.id and direction <> 'note' and status <> 'canceled' order by seq desc limit 1) m on true
    where a.enabled and a.trigger = 'no_reply' and extract(hour from now() at time zone ${theirZone(sql)}) between 9 and 19 and w.active and v.status = 'open' and not v.needs_human and v.waiting_since is null and not exists (select 1 from later_messages l where l.conversation_id = v.id and l.status = 'waiting')
      and m.direction = 'out' and m.sender in ('agent','ai')
      and m.created_at < now() - a.delay_hours * interval '1 hour' and m.created_at > now() - (a.delay_hours + 48) * interval '1 hour'
      and not exists (select 1 from automation_runs r where r.automation_id = a.id and r.conversation_id = v.id and r.anchor = m.id::text)
    limit 200`;
  for (const d of due) {
    try {
      await sql.begin(async (tx) => {
        const [conv] = await tx<Conversation[]>`select * from conversations where id = ${d.conversation_id}`;
        const [ws] = await tx<Workspace[]>`select * from workspaces where id = ${conv.workspace_id}`;
        const [contact] = await tx<Contact[]>`select * from contacts where id = ${conv.contact_id}`;
        const [rule] = await tx<Automation[]>`select * from automations where id = ${d.automation_id}`;
        // Proactive templates go only to people who agreed to receive them.
        if (rule.actions.some((a) => a.type === "send_template") && contact.opt_in !== "opted_in") throw new UserError("Contact has not opted in");
        await runRule(tx, ws, conv, contact, rule, d.anchor);
      });
    } catch (e) {
      // The rollback removed the run marker; record it so a chat that can't be messaged isn't retried every minute.
      await sql`insert into automation_runs (automation_id, conversation_id, anchor, did) values (${d.automation_id}, ${d.conversation_id}, ${d.anchor}, false) on conflict do nothing`;
      if (!(e instanceof UserError)) console.error("follow-up failed", e);
    }
  }
}
