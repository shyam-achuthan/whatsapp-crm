import type { Ctx } from "./auth";
import { sha256 } from "./crypto";
import { sql, type Db } from "./db";
import { standsIn } from "./due";
import { alertAdmins, emitAssigned, fairTurn, isAvailable } from "./routing";
import { alertUsers } from "./events";
import { UserError } from "./outbound";
import type { Conversation } from "./types";

/** Only what the rules need, so they can be tested without a signed-in request. */
export type Viewer = Pick<Ctx, "user" | "role" | "leads"> & { ws: Pick<Ctx["ws"], "id" | "visibility" | "mask_numbers"> };
const boss = (c: Viewer) => c.role !== "agent";

/**
 * Chats this person may open. Expects conversations aliased as v.
 * Everyone keeps the customers they own or are covering. Unassigned chats stay visible to the group so someone can pick them up.
 */
export function seesChat(c: Viewer, db: Db = sql) {
  if (boss(c) || c.ws.visibility === "all") return db`true`;
  return db`(v.assignee_id = ${c.user.id} or v.owner_id = ${c.user.id} or exists (select 1 from team_members x where x.team_id = v.team_id and x.user_id = ${c.user.id} ${c.ws.visibility === "group" ? db`` : db`and (x.lead or v.assignee_id is null)`}))`;
}
/** Contacts this person may open. Expects contacts aliased as c. */
export function seesContact(c: Viewer, db: Db = sql) {
  if (boss(c) || c.ws.visibility === "all") return db`true`;
  return db`(exists (select 1 from conversations v where v.contact_id = c.id and ${seesChat(c, db)}) or (c.created_by = ${c.user.id} and not exists (select 1 from conversations v where v.contact_id = c.id)))`;
}
/** Deals this person may open. Expects deals aliased as d and their contacts as c. */
export function seesDeal(c: Viewer, db: Db = sql) {
  if (boss(c) || c.ws.visibility === "all") return db`true`;
  return db`(${standsIn(db, c.user.id, false)} or d.owner_id = ${c.user.id} or d.won_by = ${c.user.id} or exists (select 1 from deal_helpers x where x.deal_id = d.id and x.user_id = ${c.user.id}) or ${seesContact(c, db)}
    or exists (select 1 from deal_people p join contacts c on c.id = p.contact_id where p.deal_id = d.id and ${seesContact(c, db)}))`;
}

export const hidesNumbers = (c: Viewer) => c.ws.mask_numbers && !boss(c) && !c.leads.length;
export const maskNumber = (n: string) => `${n.slice(0, 2)}••••••${n.slice(-4)}`;
/** Finds a contact (aliased as c) by phone number, however it was typed. Where numbers are hidden, only what is shown or already known can be searched, so they can't be guessed digit by digit. */
export function matchesNumber(c: Viewer, q: string, db: Db = sql) {
  const d = /^[+\d\s().-]+$/.test(q) ? q.replace(/\D/g, "") : "";
  if (!d) return db`false`;
  // A customer's other numbers find them too.
  const by = (test: (col: ReturnType<Db>) => ReturnType<Db>) => db`(${test(db`c.wa_id`)} or c.id in (select w.contact_id from contact_ways w where w.workspace_id = ${c.ws.id} and ${test(db`w.wa_id`)}))`;
  if (!hidesNumbers(c)) return by((col) => db`${col} like ${`%${d}%`}`);
  return by((col) => (d.length === 4 ? db`${col} like ${`%${d}`}` : db`${col} = ${d}`));
}
/** Replaces phone numbers before anything reaches the browser of someone who shouldn't have them. */
export function cloak<T extends object>(c: Viewer, rows: readonly T[]): T[] {
  if (!hidesNumbers(c)) return [...rows];
  return rows.map((r) => { const o = { ...r } as any; if (o.wa_id) o.wa_id = maskNumber(o.wa_id); if (o.wa_user_id) o.wa_user_id = "hidden"; if (o.also) o.also = o.also.map(maskNumber); if (o.reach) o.reach = maskNumber(o.reach); return o; });
}

/** Loads a chat for an action. A chat that exists but is off limits gets the same answer as one that doesn't, and is recorded. */
export async function openChat(c: Viewer, id: string): Promise<Conversation> {
  const [v] = await sql<(Conversation & { ok: boolean })[]>`select v.*, ${seesChat(c)} as ok from conversations v where v.id = ${id} and v.workspace_id = ${c.ws.id}`;
  if (v && !v.ok) await record(c, "denied", { contact: v.contact_id, within: 5 });
  if (!v?.ok) throw new UserError("Conversation not found.");
  const { ok: _, ...conv } = v;
  return conv as Conversation;
}

export type LogKind = "opened" | "denied" | "searched" | "exported" | "imported" | "deleted" | "signed_in" | "removed_person" | "role" | "changed" | "access" | "api_key" | "webhook" | "password_link" | "password" | "codes" | "invited" | "agency" | "joined" | "pay_details";
/** Adds to the access record. within = minutes during which the same thing isn't written twice. */
export async function record(c: Viewer, kind: LogKind, o: { contact?: string; detail?: string; within?: number } = {}, db: Db = sql) {
  const detail = (o.detail ?? "").slice(0, kind === "deleted" ? 4000 : 300), contact = o.contact ?? null;
  await db`insert into access_log (workspace_id, user_id, user_name, kind, contact_id, detail) select ${c.ws.id}, ${c.user.id}, ${c.user.name}, ${kind}, ${contact}, ${detail}
    where ${!o.within} or not exists (select 1 from access_log where workspace_id = ${c.ws.id} and user_id = ${c.user.id} and kind = ${kind} and contact_id is not distinct from ${contact}::uuid and detail = ${detail} and at > now() - ${o.within ?? 0} * interval '1 minute')`;
}

/** Shares a leaver's open deals evenly among the available people in each customer's group, so promised follow-ups keep an owner. The customer goes with the deal. */
async function shareDeals(db: Db, wsId: string, leaver: string, chats: string[], deals: string[]) {
  // Where a colleague already has the customer, they get the deal too.
  const kept = await db`update deals d set owner_id = v.owner_id from (select distinct on (contact_id) contact_id, owner_id from conversations where workspace_id = ${wsId} and owner_id is not null order by contact_id, last_message_at desc nulls last) v where v.contact_id = d.contact_id and d.id = any(${deals}::uuid[]) returning d.id, (select name from users where id = d.owner_id) as name`;
  for (const k of kept) await db`insert into deal_events (workspace_id, deal_id, kind, detail) values (${wsId}, ${k.id}, 'owner', ${k.name})`;
  const given = await db`with e as (select d.id, d.contact_id, v.team_id, min(d.follow_up_on) over (partition by d.contact_id) as soon, min(d.created_at) over (partition by d.contact_id) as since from deals d join stages s on s.id = d.stage_id and (s.kind = 'open' or (s.kind = 'won' and coalesce(d.balance_due_on, d.follow_up_on) is not null))
        join lateral (select coalesce((select team_id from conversations v where v.contact_id = d.contact_id order by (v.id = any(${chats}::uuid[])) desc, last_message_at desc nulls last limit 1), (select id from teams where workspace_id = ${wsId} and is_default)) as team_id) v on true where d.workspace_id = ${wsId} and d.owner_id is null and (d.id = any(${deals}::uuid[]) or exists (select 1 from conversations v where v.contact_id = d.contact_id and v.id = any(${chats}::uuid[])))),
      d as (select *, dense_rank() over (partition by team_id order by soon nulls last, since, contact_id) as n from e), -- One customer's deals stay together
      p as (select t.team_id, m.user_id, u.name, row_number() over (partition by t.team_id order by (select count(*) from deals x join stages s on s.id = x.stage_id and s.kind = 'open' where x.workspace_id = ${wsId} and x.owner_id = m.user_id), m.user_id) as n, count(*) over (partition by t.team_id) as of
        from team_members t join memberships m on m.user_id = t.user_id and m.workspace_id = t.workspace_id join users u on u.id = m.user_id where t.workspace_id = ${wsId} and m.user_id <> ${leaver} and ${isAvailable(db)})
    update deals set owner_id = p.user_id from d join p on p.team_id = d.team_id and (d.n - 1) % p.of + 1 = p.n where deals.id = d.id returning deals.id, deals.contact_id, p.user_id, p.name`;
  for (const g of given) {
    await db`insert into deal_events (workspace_id, deal_id, kind, detail) values (${wsId}, ${g.id}, 'owner', ${g.name})`;
    await db`update conversations set owner_id = ${g.user_id} where contact_id = ${g.contact_id} and owner_id is null and id = any(${chats}::uuid[])`;
  }
  // Nobody was free. A deal without an owner is easy to miss, so an admin hears about it.
  const [left] = await db`select count(*)::int as n from deals where id = any(${deals}::uuid[]) and owner_id is null`;
  if (left.n) await alertAdmins(db, wsId, `${left.n} ${left.n === 1 ? "deal has" : "deals have"} no owner now. Choose someone in the pipeline`);
}
/** Whether someone may set a person away or add leave for them: themselves, an admin, or a lead of a group they're in. A lead can't do this to an admin. */
export async function mayPlan(c: Viewer, userId: string, db: Db = sql) {
  if (userId === c.user.id || boss(c)) return true;
  return c.leads.length > 0 && (await db`select 1 from team_members t join memberships m on m.workspace_id = t.workspace_id and m.user_id = t.user_id where t.workspace_id = ${c.ws.id} and t.user_id = ${userId} and t.team_id = any(${c.leads}::uuid[]) and m.role = 'agent' limit 1`).length > 0;
}
/** An unused link must not undo a removal or a changed role, whether it was sent to them or made by them. */
export const dropInvites = (db: Db, wsId: string, userId: string) => db`delete from invites where workspace_id = ${wsId} and accepted_at is null and (made_by = ${userId} or lower(email) = (select lower(email) from users where id = ${userId}))`;
/** API keys and webhooks someone made. They keep working when the person is gone. */
export const madeBy = async (db: Db, wsId: string, userId: string) => (await db`select (select count(*) from api_keys where workspace_id = ${wsId} and made_by = ${userId})::int + (select count(*) from webhook_endpoints where workspace_id = ${wsId} and made_by = ${userId})::int as n`)[0].n as number;
/** Where numbers are hidden, trying many of them would find out whose is whose. Enough for real work, too few for guessing. */
export async function mayTry(c: Viewer, q: string): Promise<boolean> {
  if (!hidesNumbers(c) || !/^[+\d\s().-]+$/.test(q) || q.replace(/\D/g, "").length < 5) return true;
  // The page looks again whenever something changes, so the same number only counts once.
  const all = `number:${c.ws.id}:${c.user.id}:`, key = all + sha256(q.replace(/\D/g, "")).slice(0, 24), tried = await sql`select distinct key from login_attempts where starts_with(key, ${all}) and at > now() - interval '15 minutes'`;
  if (tried.some((t) => t.key === key)) return true;
  if (tried.length >= 40) return false;
  await sql`insert into login_attempts (key) values (${key})`;
  return true;
}
/** Takes someone out of the workspace at once. Their customers, numbers and open deals go to one person, or back to the group. */
export async function removePerson(db: Db, wsId: string, userId: string, to: string | null) {
  if (to === userId) throw new UserError("Choose someone else to take over.");
  if (to && !(await db`select 1 from memberships where workspace_id = ${wsId} and user_id = ${to}`).length) throw new UserError("That person isn't in this workspace.");
  const moved = await db`select id, status = 'open' and waiting_since is not null and assignee_id = ${userId} as waits, status = 'open' and assignee_id = ${userId} as had from conversations where workspace_id = ${wsId} and ${userId} in (owner_id, assignee_id)`;
  await db`insert into conversation_events (workspace_id, conversation_id, kind, from_user, to_user) select workspace_id, id, 'left', ${userId}, ${to} from conversations where workspace_id = ${wsId} and status = 'open' and ${userId} in (owner_id, assignee_id)`;
  await db`update conversations set assignee_id = case when assignee_id = ${userId} then ${to} else assignee_id end, owner_id = case when owner_id = ${userId} then ${to} else owner_id end where workspace_id = ${wsId} and ${userId} in (owner_id, assignee_id)`;
  const deals = await db`update deals d set owner_id = ${to} from stages s where s.id = d.stage_id and (s.kind = 'open' or (s.kind = 'won' and coalesce(d.balance_due_on, d.follow_up_on) is not null)) and d.workspace_id = ${wsId} and coalesce(d.owner_id, d.won_by) = ${userId} returning d.id`;
  if (to) for (const v of moved) { if (v.waits) await fairTurn(db, v.id, to); if (v.had) await emitAssigned(db, v.id, "left"); }
  const waits = moved.filter((v) => v.waits).length;
  if (to && waits) await alertUsers(db, wsId, undefined, [to], `${waits} waiting ${waits === 1 ? "customer" : "customers"} of a colleague who left ${waits === 1 ? "is" : "are"} yours now`);
  if (!to) await shareDeals(db, wsId, userId, moved.map((v) => v.id), deals.map((d) => d.id));
  const visits = (await db`update bookings set user_id = ${to} where workspace_id = ${wsId} and user_id = ${userId} and status in ('waiting','confirmed','change') and (at is null or at > now()) returning kind`).filter((b) => b.kind === "visit").length;
  if (visits && to) await alertUsers(db, wsId, undefined, [to], `${visits} ${visits === 1 ? "visit" : "visits"} of a colleague who left ${visits === 1 ? "is" : "are"} yours now. See Bookings`);
  else if (visits) await alertAdmins(db, wsId, `${visits} ${visits === 1 ? "visit has" : "visits have"} nobody going now. Choose someone under Bookings`);
  const later = (await db`update later_messages set author_id = coalesce(${to}, author_id) where workspace_id = ${wsId} and author_id = ${userId} and status = 'waiting' returning 1`).length;
  if (later) { const text = `${later} scheduled ${later === 1 ? "message" : "messages"} of a colleague who left`; if (to) await alertUsers(db, wsId, undefined, [to], `${text} ${later === 1 ? "is" : "are"} yours now. Check what ${later === 1 ? "it says" : "they say"}`); else await alertAdmins(db, wsId, `${text} won't go out. Write ${later === 1 ? "it" : "them"} again if ${later === 1 ? "it's" : "they're"} still needed`); }
  await db`update numbers set owner_id = ${to} where workspace_id = ${wsId} and owner_id = ${userId}`;
  await db`update sessions set workspace_id = null where workspace_id = ${wsId} and user_id = ${userId}`;
  await dropInvites(db, wsId, userId);
  await db`delete from memberships where workspace_id = ${wsId} and user_id = ${userId}`;
  return moved.length;
}
