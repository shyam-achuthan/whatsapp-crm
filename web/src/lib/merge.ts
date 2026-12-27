import { record, type Viewer } from "./access";
import { sql, type Db } from "./db";
import { notify } from "./events";
import { UserError } from "./outbound";
import { emit } from "./outgoing-webhooks";
import type { Contact, Conversation } from "./types";

const SENDING = "Something is on its way to this customer right now. Try again in a minute.";
async function pair(db: Db, wsId: string, keep: string, gone: string, lock = false) {
  if (keep === gone) throw new UserError("Choose a different customer.");
  const rows = await db<Contact[]>`select * from contacts where workspace_id = ${wsId} and id in (${keep}, ${gone}) order by id ${lock ? db`for update` : db``}`;
  const a = rows.find((c) => c.id === keep), b = rows.find((c) => c.id === gone);
  if (!a || !b) throw new UserError("Contact not found.");
  return { a, b };
}
export interface MergePlan { chats: number; together: number; deals: number; bookings: number; bothOpen: boolean; numbers: boolean; optOut: boolean }
/** What would happen, before anything does. */
export async function planMerge(db: Db, wsId: string, keep: string, gone: string): Promise<MergePlan> {
  const { a, b } = await pair(db, wsId, keep, gone);
  const open = (id: string) => db`exists (select 1 from deals d join stages s on s.id = d.stage_id where d.contact_id = ${id} and s.kind = 'open')`;
  const [n] = await db<{ chats: number; together: number; deals: number; bookings: number; both: boolean }[]>`select (select count(*)::int from conversations where contact_id = ${gone}) as chats,
    (select count(*)::int from conversations x join conversations y on y.number_id = x.number_id where x.contact_id = ${keep} and y.contact_id = ${gone}) as together,
    (select count(*)::int from deals where contact_id = ${gone}) as deals, (select count(*)::int from bookings where contact_id = ${gone}) as bookings, ${open(keep)} and ${open(gone)} as both`;
  return { chats: n.chats, together: n.together, deals: n.deals, bookings: n.bookings, bothOpen: n.both, numbers: !!(a.wa_id && b.wa_id), optOut: (a.opt_in === "opted_out") !== (b.opt_in === "opted_out") };
}

/** Points every row that refers to one record at another. It asks the database what refers to it, so a table added later can't be forgotten and lost with the old record. */
async function repoint(db: Db, parent: "contacts" | "conversations", from: string, to: string) {
  const refs = await db<{ t: string; c: string }[]>`select r.relname as t, a.attname as c from pg_constraint k join pg_class r on r.oid = k.conrelid join pg_attribute a on a.attrelid = k.conrelid and a.attnum = k.conkey[1] where k.contype = 'f' and k.confrelid = ${parent}::regclass`;
  for (const { t, c } of refs) await db`update ${db(t)} set ${db(c)} = ${to} where ${db(c)} = ${from}`;
}
/** Work that is already planned, such as an AI answer, follows the chat. */
const follow = (db: Db, from: string, to: string) => db`update jobs set payload = replace(payload::text, ${from}, ${to})::jsonb where status = 'pending' and position(${from} in payload::text) > 0`;

/** Two records turn out to be one person. Chats, deals and everything else move to the one that is kept. Only ever done by a person, never guessed. */
export async function mergeContacts(c: Viewer, keep: string, gone: string) {
  return sql.begin(async (tx) => {
    // The same lock that guards new customers, so nobody writes in halfway through.
    await tx`select pg_advisory_xact_lock(hashtext(${`contact:${c.ws.id}`}))`;
    const { a, b } = await pair(tx, c.ws.id, keep, gone, true);
    const chats = await tx<Conversation[]>`select * from conversations where contact_id in (${keep}, ${gone}) order by id for update`;
    if ((await tx`select 1 from messages where conversation_id = any(${chats.map((v) => v.id)}::uuid[]) and status in ('queued','sending') union all select 1 from jobs where status = 'running' and payload->>'conversationId' = any(${chats.map((v) => v.id)}::text[]) limit 1`).length) throw new UserError(SENDING);

    // Its number stays known. A chat keeps answering on the number the customer last used there.
    // If only the other record has a phone number, that one becomes the main one, so calling and looking up orders keep working.
    const swap = !a.wa_id && !!b.wa_id, extra = swap ? a : b;
    const [way] = await tx<{ id: string }[]>`insert into contact_ways (workspace_id, contact_id, wa_id, wa_user_id, wa_proven) values (${c.ws.id}, ${keep}, ${extra.wa_id}, ${extra.wa_user_id}, ${extra.wa_proven}) returning id`;
    await tx`update conversations set way_id = ${way.id} where contact_id = ${extra.id} and way_id is null`;
    const label = b.name || b.username || (b.wa_id ? `number ending ${b.wa_id.slice(-4)}` : "hidden number"), touched: string[] = [];
    for (const s of chats.filter((v) => v.contact_id === gone)) {
      const t = chats.find((v) => v.contact_id === keep && v.number_id === s.number_id);
      if (t) {
        await tx`delete from automation_runs x where conversation_id = ${s.id} and exists (select 1 from automation_runs y where y.automation_id = x.automation_id and y.conversation_id = ${t.id} and y.anchor = x.anchor)`;
        await repoint(tx, "conversations", s.id, t.id);
        // Whichever has waited longest keeps its clock, so joining never hides a late customer. The last number they used, and what it says in the list, come from the newer chat.
        await tx`with s as (select * from conversations where id = ${s.id}), later as (select v.* from conversations v where v.id in (${s.id}, ${t.id}) order by last_inbound_at desc nulls last, last_message_at desc limit 1),
            top as (select v.* from conversations v where v.id in (${s.id}, ${t.id}) order by last_message_at desc limit 1), wait as (select v.* from conversations v where v.id in (${s.id}, ${t.id}) order by waiting_since nulls last, (v.id = ${t.id}) desc limit 1)
          update conversations t set way_id = later.way_id, last_inbound_at = later.last_inbound_at, last_message_at = top.last_message_at, preview = top.preview, unread = t.unread + s.unread,
            status = case when 'open' in (t.status, s.status) then 'open' else 'closed' end, created_at = least(t.created_at, s.created_at), touched_at = greatest(t.touched_at, s.touched_at),
            owner_id = coalesce(t.owner_id, s.owner_id), owner_auto = case when t.owner_id is null then s.owner_auto else t.owner_auto end,
            assignee_id = case when wait.waiting_since is not null then coalesce(wait.assignee_id, t.assignee_id, s.assignee_id) when t.status = 'open' or s.status = 'closed' then coalesce(t.assignee_id, s.assignee_id) else coalesce(s.assignee_id, t.assignee_id) end,
            ai_on = (t.ai_on or t.status = 'closed') and (s.ai_on or s.status = 'closed'), needs_human = (t.needs_human and t.status = 'open') or (s.needs_human and s.status = 'open'), handoff_reason = coalesce(t.handoff_reason, s.handoff_reason),
            waiting_since = wait.waiting_since, target_at = wait.target_at, due_at = wait.due_at, warn_at = wait.warn_at, escalated_at = wait.escalated_at, missed_by = wait.missed_by, misses = wait.misses, late = wait.late, promises = wait.promises, promised = wait.promised
          from s, later, top, wait where t.id = ${t.id}`;
        await follow(tx, s.id, t.id);
        await tx`delete from conversations where id = ${s.id}`;
      }
      touched.push((t ?? s).id);
    }
    // Rows that would now say the same thing twice.
    await tx`delete from deal_people p where (p.contact_id = ${gone} and exists (select 1 from deal_people q where q.deal_id = p.deal_id and q.contact_id = ${keep})) or (p.contact_id in (${keep}, ${gone}) and exists (select 1 from deals d where d.id = p.deal_id and d.contact_id in (${keep}, ${gone})))`;
    await tx`delete from broadcast_recipients r where r.contact_id = ${gone} and exists (select 1 from broadcast_recipients q where q.broadcast_id = r.broadcast_id and q.contact_id = ${keep})`;
    await repoint(tx, "contacts", gone, keep);
    await tx`update broadcasts set only_to = array_replace(only_to, ${gone}::uuid, ${keep}::uuid) where workspace_id = ${c.ws.id} and ${gone}::uuid = any(only_to)`;
    await follow(tx, gone, keep);
    // A STOP on either one counts. A yes never overrides it.
    const consent = [a, b].find((x) => x.opt_in === "opted_out") ?? (a.opt_in !== "unknown" ? a : b);
    await tx`delete from contacts where id = ${gone}`;
    if (swap) await tx`update contacts set wa_id = ${b.wa_id}, wa_user_id = ${b.wa_user_id}, wa_proven = ${b.wa_proven} where id = ${keep}`;
    await tx`update contacts set name = coalesce(nullif(name, ''), ${b.name}), username = coalesce(username, ${b.username}), email = coalesce(email, ${b.email}), company = coalesce(company, ${b.company}), timezone = coalesce(timezone, ${b.timezone}),
        notes = concat_ws(e'\n\n', nullif(notes, ''), nullif(${b.notes}::text, '')), tags = (select coalesce(array_agg(distinct x), '{}') from unnest(tags || ${b.tags}::text[]) x), created_at = least(created_at, ${b.created_at}),
        lead_source = coalesce(nullif(lead_source, ''), ${b.lead_source}), opt_in = ${consent.opt_in}, opt_in_at = ${consent.opt_in_at}, opt_in_source = ${consent.opt_in_source} where id = ${keep}`;
    for (const id of touched) await tx`insert into conversation_events (workspace_id, conversation_id, kind, by_user, note) values (${c.ws.id}, ${id}, 'joined', ${c.user.id}, ${label.slice(0, 200)})`;
    await record(c, "joined", { contact: keep, detail: `${label}${b.wa_id && b.name ? `, number ending ${b.wa_id.slice(-4)}` : ""}` }, tx);
    await emit(tx, c.ws.id, "contact.merged", { contact_id: keep, merged_contact_id: gone });
    await notify(tx, c.ws.id);
    const [chat] = await tx`select id from conversations where contact_id = ${keep} order by last_message_at desc limit 1`;
    return { chat: (chat?.id as string) ?? null };
  });
}
