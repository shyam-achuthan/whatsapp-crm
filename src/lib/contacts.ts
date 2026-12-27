import type { Db } from "./db";
import type { Contact, Conversation } from "./types";
import { knownPhone } from "./whatsapp";

type Way = Pick<Contact, "wa_id" | "wa_user_id" | "wa_proven">;
/** Where a chat's messages go: the number the customer last used in it, or their main one. */
export async function addressOf(db: Db, conversationId: string): Promise<Way> {
  const [w] = await db<Way[]>`select w.wa_id, w.wa_user_id, w.wa_proven from conversations v join contact_ways w on w.id = v.way_id where v.id = ${conversationId}`;
  return w ?? (await db<Way[]>`select c.wa_id, c.wa_user_id, c.wa_proven from conversations v join contacts c on c.id = v.contact_id where v.id = ${conversationId}`)[0];
}
/** The number to look a customer up by. For someone who hides theirs in this chat, their main one if we know it. */
export async function phoneOf(db: Db, conversationId: string) {
  const [c] = await db<Way[]>`select c.wa_id, c.wa_user_id, c.wa_proven from conversations v join contacts c on c.id = v.contact_id where v.id = ${conversationId}`;
  return knownPhone(await addressOf(db, conversationId)) ?? knownPhone(c);
}

/** One chat per customer per number. A customer who already has an owner in the group keeps that person on its shared numbers. */
export async function conversationFor(db: Db, workspaceId: string, contactId: string, numberId: string, status: Conversation["status"] = "open"): Promise<Conversation> {
  await db`insert into conversations (workspace_id, contact_id, number_id, team_id, owner_id, status, way_id)
    select n.workspace_id, ${contactId}, n.id, n.team_id, coalesce(n.owner_id, (select o.owner_id from conversations o where o.contact_id = ${contactId} and o.team_id = n.team_id and o.owner_id is not null order by o.last_message_at desc limit 1)), ${status}, (select o.way_id from conversations o where o.contact_id = ${contactId} and o.last_inbound_at is not null order by o.last_inbound_at desc limit 1)
    from numbers n where n.id = ${numberId} and n.workspace_id = ${workspaceId} on conflict (contact_id, number_id) do nothing`;
  const [v] = await db<Conversation[]>`select * from conversations where contact_id = ${contactId} and number_id = ${numberId} and workspace_id = ${workspaceId}`;
  return v;
}
/** The number to reach someone from: the one they already use, then the sender's own, then the main one. Numbers that are down come last. */
export async function pickNumber(db: Db, workspaceId: string, contactId?: string, userId?: string, sees?: ReturnType<Db>): Promise<string> {
  const [n] = await db<{ id: string }[]>`select n.id from numbers n left join conversations v on v.number_id = n.id and v.contact_id = ${contactId ?? null}
    where n.workspace_id = ${workspaceId} order by ${sees ? db`(v.id is not null and not ${sees}), ` : db``}(n.active and n.health = 'ok') desc, v.last_message_at desc nulls last, ${sees ? db`exists (select 1 from team_members t where t.team_id = n.team_id and t.user_id = ${userId ?? null}) desc, ` : db``}(n.owner_id = ${userId ?? null}) desc nulls last, n.is_default desc limit 1`;
  return n.id;
}

/** Matches on user ID or phone, since Meta may send either. Fills in whichever identifier was missing. */
export async function matchContact(db: Db, workspaceId: string, id: { waId?: string; userId?: string; name?: string; username?: string }, source: string): Promise<{ contact: Contact; created: boolean; way: string | null }> {
  const { waId = null, userId = null, name = "", username = null } = id;
  await db`select pg_advisory_xact_lock(hashtext(${`contact:${workspaceId}`}))`;
  // A number the team typed for someone who hides theirs turns out to be somebody else's. The real owner gets their own record, and the claim stays as a note.
  if (waId) await db`update contacts set wa_id = null, notes = concat_ws(e'\n', nullif(notes, ''), ${`Number they gave, which also reached us as a separate customer: ending ${waId.slice(-4)}`}::text) where workspace_id = ${workspaceId} and wa_id = ${waId} and wa_user_id is not null and not wa_proven and wa_user_id is distinct from ${userId}`;
  if (waId) await db`update contact_ways set wa_id = null where workspace_id = ${workspaceId} and wa_id = ${waId} and wa_user_id is not null and not wa_proven and wa_user_id is distinct from ${userId}`;
  const ways = await db<(Way & { id: string; contact_id: string })[]>`select * from contact_ways where workspace_id = ${workspaceId} and (wa_user_id = ${userId} or wa_id = ${waId}) order by (wa_user_id = ${userId}) desc nulls last`;
  const found = await db<Contact[]>`select * from contacts where workspace_id = ${workspaceId} and (wa_user_id = ${userId} or wa_id = ${waId}) order by (wa_user_id = ${userId}) desc nulls last`;
  // The ID WhatsApp gives is surer than a number, on the main record and on the extra ones alike.
  const main = found.length > 0 && (found[0].wa_user_id === userId && !!userId || !(ways[0]?.wa_user_id && ways[0].wa_user_id === userId));
  if (ways.length && !main) {
    const [w] = ways;
    if (ways.length === 1 && !found.length) await db`update contact_ways set wa_id = coalesce(${waId}, wa_id), wa_user_id = coalesce(${userId}, wa_user_id), wa_proven = wa_proven or ${!!waId && !!userId} where id = ${w.id}`;
    const [contact] = await db<Contact[]>`update contacts set username = coalesce(username, ${username}), name = case when name = '' then ${name} else name end where id = ${w.contact_id} returning *`;
    return { contact, created: false, way: w.id };
  }
  if (found.length) {
    // With two matches, each identifier already has an owner, so leave both records alone.
    const fill = found.length === 1 && !ways.length;
    const [contact] = await db<Contact[]>`update contacts set
        wa_id = ${fill ? db`coalesce(${waId}, wa_id)` : db`wa_id`}, wa_user_id = ${fill ? db`coalesce(${userId}, wa_user_id)` : db`wa_user_id`},
        wa_proven = wa_proven or ${fill && !!waId && !!userId}, username = coalesce(${username}, username), name = case when name = '' then ${name} else name end
      where id = ${found[0].id} returning *`;
    return { contact, created: false, way: null };
  }
  const [contact] = await db<Contact[]>`insert into contacts (workspace_id, name, wa_id, wa_user_id, username, source, wa_proven)
    values (${workspaceId}, ${name}, ${waId}, ${userId}, ${username}, ${source}, ${!!waId && !!userId}) returning *`;
  return { contact, created: true, way: null };
}
