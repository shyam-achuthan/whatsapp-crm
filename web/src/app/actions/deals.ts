"use server";
import { z } from "zod";
import { act, firstTime, str, uuid, type Result } from "@/lib/action";
import { can, type Ctx } from "@/lib/auth";
import { matchesNumber, cloak, record, seesChat, seesContact, seesDeal, hidesNumbers, mayTry } from "@/lib/access";
import { sql } from "@/lib/db";
import { createDeal, logDeal, LOST_REASONS, moveTo, setCredit, workedOn, type DealRow } from "@/lib/deals";
import { alertUsers, notify } from "@/lib/events";
import { payAsk } from "@/lib/collect";
import type { Contact } from "@/lib/types";
import { passMany } from "@/lib/bulk";
import { UserError } from "@/lib/outbound";
import { notLater } from "@/lib/payments";

async function load(c: Ctx, id: string) {
  const { ws, role } = c;
  const [d] = await sql<(DealRow & { kind: string })[]>`select d.*, d.follow_up_on::text as follow_up_on, s.kind from deals d join stages s on s.id = d.stage_id join contacts c on c.id = d.contact_id where d.id = ${uuid(id)} and d.workspace_id = ${ws.id} and ${seesDeal(c)}`;
  if (!d) throw new UserError("Deal not found.");
  // Won deals decide who gets paid, so only an admin can change them afterwards.
  if (d.kind === "won" && d.won_at && !can(role, "admin")) throw new UserError("This deal is won. Ask an admin to change it.");
  return d;
}
export async function moveDeal(id: string, stage: string) {
  return act("agent", async (c) => {
    const d = await load(c, id);
    const [s] = await sql`select kind from stages where id = ${uuid(stage)} and workspace_id = ${c.ws.id}`;
    if (s?.kind !== "open") throw new UserError("Say who converted it, or why it was lost.");
    await sql.begin((tx) => moveTo(tx, d.id, stage, c.ws.id, { by: c.user.id }));
    return { ok: "" };
  });
}
export async function closeDeal(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const d = await load(c, str(f, "id")), stage = uuid(str(f, "stage"));
    const [s] = await sql`select kind from stages where id = ${stage} and workspace_id = ${c.ws.id}`;
    if (s?.kind === "won") {
      const value = z.coerce.number("Enter a number for the value.").min(0).max(1e12).parse(str(f, "value") || "0");
      const wonBy = str(f, "won_by") ? uuid(str(f, "won_by")) : null, again = laterDay(str(f, "renew_on"), c.ws.timezone);
      await sql.begin(async (tx) => {
        if (Number(d.value) !== value) { await tx`update deals set value = ${value} where id = ${d.id}`; await logDeal(tx, d, "value", String(value), c.user.id); }
        await moveTo(tx, d.id, stage, c.ws.id, { by: c.user.id, wonBy, helpers: f.getAll("helper").map(uuid), keep: f.get("keep") === "1" });
        if (again) { await tx`update deals set renew_on = ${again} where id = ${d.id}`; await logDeal(tx, d, "renews", again, c.user.id); }
      });
      return { ok: "Deal won" };
    }
    if (s?.kind !== "lost") throw new UserError("Choose a stage.");
    const reason = z.enum(LOST_REASONS, "Choose why it was lost.").parse(str(f, "reason"));
    await sql.begin((tx) => moveTo(tx, d.id, stage, c.ws.id, { by: c.user.id, lostReason: reason, note: str(f, "note").slice(0, 300) }));
    return { ok: "Marked as lost" };
  });
}
export async function saveDeal(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const { ws, user } = c, id = str(f, "id");
    const v = z.object({ title: z.string().min(1, "Give the deal a title.").max(200), value: z.coerce.number("Enter a number for the value.").min(0, "Value can't be negative.").max(1e12) }).parse({ title: str(f, "title"), value: str(f, "value") || "0" });
    let owner = str(f, "owner") ? uuid(str(f, "owner")) : null;
    if (owner && !(await sql`select 1 from memberships where workspace_id = ${ws.id} and user_id = ${owner}`).length) throw new UserError("Choose someone in this workspace.");
    let due = z.union([z.literal(""), z.iso.date("Choose a date.")]).parse(str(f, "follow_up_on")) || null, note = str(f, "follow_up_note").slice(0, 300);
    if (!id) {
      const [ct] = await sql`select c.id from contacts c where c.id = ${uuid(str(f, "contact"))} and c.workspace_id = ${ws.id} and ${seesContact(c)}`;
      if (!ct) throw new UserError("Choose a contact.");
      await sql.begin(async (tx) => {
        if (!(await firstTime(tx, user.id, "deal", f))) return;
        const d = await createDeal(tx, { wsId: ws.id, contactId: ct.id, stageId: uuid(str(f, "stage")), title: v.title, value: v.value, by: user.id, ownerId: owner ?? user.id });
        await tx`update deals set follow_up_on = ${due}, follow_up_note = ${note} where id = ${d.id} and won_at is null and lost_at is null`;
      });
    } else {
      const d = await load(c, id);
      // Only what this person changed is saved, so a window left open can't undo a colleague's change.
      const was = z.record(z.string(), z.string()).catch({}).parse(JSON.parse(str(f, "was") || "{}")), same = (k: string) => k in was && was[k] === String(f.get(k) ?? "");
      if (same("title")) v.title = d.title;
      if (same("value")) v.value = Number(d.value);
      if (same("owner")) owner = d.owner_id;
      if (same("follow_up_on") && same("follow_up_note")) { due = d.follow_up_on; note = d.follow_up_note; }
      await sql.begin(async (tx) => {
        await tx`update deals set title = ${v.title}, value = ${v.value}, owner_id = ${owner}${f.has("follow_up_on") ? tx`, follow_up_on = ${due}, follow_up_note = ${note}` : tx``} where id = ${d.id}`;
        if (Number(d.value) !== v.value) await logDeal(tx, d, "value", String(v.value), user.id, d.won_at ? { on: d.won_at, delta: v.value - Number(d.value) } : undefined);
        if (d.owner_id !== owner) await logDeal(tx, d, "owner", owner ? (await tx`select name from users where id = ${owner}`)[0].name : "", user.id);
        if (owner && d.owner_id !== owner && owner !== user.id) await alertUsers(tx, ws.id, undefined, [owner], `The deal "${v.title.slice(0, 80)}" is yours now`);
        if (due && due !== d.follow_up_on) await logDeal(tx, d, "follow_up", `${due}${note ? `: ${note}` : ""}`, user.id);
        if (d.won_at && f.has("won_by") && !(same("won_by") && was.helpers === f.getAll("helper").sort().join())) {
          const old = (await tx`select user_id from deal_helpers where deal_id = ${d.id} order by 1`).map((r) => r.user_id).join(), next = f.getAll("helper").map(uuid);
          const wonBy = str(f, "won_by") ? uuid(str(f, "won_by")) : null;
          if (wonBy !== d.won_by || old !== [...next].filter((x) => x !== wonBy).sort().join()) await setCredit(tx, { ...d, owner_id: null }, wonBy, next, user.id);
        }
      });
    }
    await notify(sql, ws.id);
    return { ok: "Deal saved" };
  });
}
export async function deleteDeal(id: string) {
  return act("agent", async (c) => {
    const d = await load(c, id);
    if (!can(c.role, "admin") && d.owner_id && d.owner_id !== c.user.id) throw new UserError("Only the deal's owner or an admin can delete it.");
    // A month that has ended keeps its total. Lost writes down the difference, deleting wouldn't.
    const month = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: c.ws.timezone }).slice(0, 7);
    if (d.won_at && month(d.won_at) < month(new Date())) throw new UserError("This sale counts in a month that has ended, so it can't be deleted. Move it to Lost, and the difference shows in that month's changes.");
    const [past] = await sql`select 1 from deal_events where deal_id = ${d.id} and delta <> 0 and about < date_trunc('month', now() at time zone ${c.ws.timezone})::date limit 1`;
    if (past) throw new UserError("This deal changed the total of a month that has ended, so it stays on record.");
    // Money on record must not vanish with the deal.
    const gone = await sql`delete from deals where id = ${d.id} and not exists (select 1 from payments where deal_id = ${d.id}) returning 1`;
    if (!gone.length) throw new UserError("This deal has payments, so it can't be deleted. Move it to Lost, or ask an admin to remove the payments first.");
    if (d.won_at) await record(c, "deleted", { detail: `Deal won ${d.won_at.toLocaleDateString("en-CA", { timeZone: c.ws.timezone })}: ${d.title}, ${d.value}` });
    return { ok: "Deal deleted" };
  });
}
/** Won deals are locked so credit can't change, but money for them still arrives, so this doesn't use the lock. */
async function paying(c: Ctx, id: string) {
  const [d] = await sql<(DealRow & { kind: string })[]>`select d.*, s.kind from deals d join stages s on s.id = d.stage_id join contacts c on c.id = d.contact_id where d.id = ${uuid(id)} and d.workspace_id = ${c.ws.id} and ${seesDeal(c)}`;
  if (!d) throw new UserError("Deal not found.");
  return d;
}
export async function addPayment(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const d = await paying(c, str(f, "id")), refund = str(f, "kind") === "refund";
    const v = z.object({ amount: z.coerce.number("Enter an amount.").positive("Enter an amount above zero.").max(1e12), on: z.iso.date("Choose the date.") }).parse({ amount: str(f, "amount"), on: str(f, "on") });
    const note = str(f, "note").slice(0, 200), amount = refund ? -v.amount : v.amount;
    await notLater(sql, c.ws.timezone, v.on);
    await sql.begin(async (tx) => {
      if (!(await firstTime(tx, c.user.id, "payment", f))) return;
      await tx`insert into payments (workspace_id, deal_id, amount, received_on, note, by_user) values (${c.ws.id}, ${d.id}, ${amount}, ${v.on}, ${note}, ${c.user.id})`;
      await logDeal(tx, d, refund ? "refund" : "payment", String(v.amount), c.user.id, { on: v.on, delta: amount });
    });
    await notify(sql, c.ws.id);
    return { ok: refund ? "Refund recorded" : "Payment recorded" };
  });
}
export async function dropPayment(id: string) {
  return act("agent", async (c) => {
    const [p] = await sql`select *, received_on::text as on from payments where id = ${uuid(id)} and workspace_id = ${c.ws.id}`;
    if (!p) throw new UserError("That payment was already removed.");
    const d = await paying(c, p.deal_id);
    if (!can(c.role, "admin") && (p.by_user !== c.user.id || +new Date(p.at) < Date.now() - 86_400_000)) throw new UserError("Only an admin can remove this. You can remove your own for one day.");
    await sql.begin(async (tx) => { await tx`delete from payments where id = ${p.id}`; await logDeal(tx, d, "payment_removed", String(p.amount), c.user.id, { on: p.on, delta: -Number(p.amount) }); });
    await notify(sql, c.ws.id);
    return { ok: "Removed" };
  });
}
/** When a won deal should open the next one. */
export async function saveRenewal(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const d = await paying(c, str(f, "id")), on = laterDay(str(f, "renew_on"), c.ws.timezone);
    if (d.kind !== "won") throw new UserError("Only a won deal can open the next one.");
    await sql`update deals set renew_on = ${on} where id = ${d.id}`; if (on) await logDeal(sql, d, "renews", on, c.user.id);
    await notify(sql, c.ws.id);
    return { ok: on ? "The next deal opens that day" : "Date removed" };
  });
}
function laterDay(v: string, tz: string) {
  const on = z.union([z.literal(""), z.iso.date("Choose a date.")]).parse(v) || null;
  if (on && on <= today(tz)) throw new UserError("Choose a day after today for the next deal.");
  return on;
}
export async function saveBalanceDue(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const d = await paying(c, str(f, "id")), due = z.union([z.literal(""), z.iso.date("Choose a date.")]).parse(str(f, "due")) || null;
    if ((await sql`select 1 from dues where deal_id = ${d.id} limit 1`).length) throw new UserError("This deal has a payment plan. Change the dates there.");
    await sql`update deals set balance_due_on = ${due} where id = ${d.id}`;
    await notify(sql, c.ws.id);
    return { ok: due ? "We'll remind you that day" : "Date removed" };
  });
}
export async function followedUp(id: string) {
  return act("agent", async (c) => { const d = await paying(c, id); await sql`update deals set follow_up_on = null, follow_up_note = '' where id = ${d.id}`; await logDeal(sql, d, "followed_up", "", c.user.id); return { ok: "Follow-up done" }; });
}
/** History, and who has been talking to the customer. Loaded only when a deal is opened. */
/** The remaining money in parts, each with its date. No parts removes the plan. */
export async function savePlan(id: string, parts: { on: string; amount: number }[]) {
  return act("agent", async (c) => {
    const d = await paying(c, id), v = z.array(z.object({ on: z.iso.date("Choose a date for every payment."), amount: z.number("Enter every amount.").positive("Every payment needs an amount above zero.").max(1e12) })).max(36).parse(parts);
    await sql.begin(async (tx) => {
      await tx`select 1 from deals where id = ${d.id} for update`;
      const [{ paid }] = await tx`select coalesce(sum(amount), 0)::float8 as paid from payments where deal_id = ${d.id}`, left = Math.round((Number(d.value) - paid) * 100), sum = v.reduce((n, p) => n + Math.round(p.amount * 100), 0);
      if (v.length && sum !== left) throw new UserError(`These add up to ${(sum / 100).toLocaleString("en")}, but ${(left / 100).toLocaleString("en")} is still to come.`);
      await tx`delete from dues where deal_id = ${d.id}`;
      if (!v.length) await tx`update deals set balance_due_on = null where id = ${d.id}`;
      // What was paid before the plan is its first part, already covered, so new money always counts towards the next date.
      const first = v.map((p) => p.on).sort()[0], all = [...(v.length && paid > 0 ? [{ on: first < today(c.ws.timezone) ? first : today(c.ws.timezone), amount: paid }] : []), ...v];
      for (const p of all) await tx`insert into dues (workspace_id, deal_id, amount, due_on) values (${c.ws.id}, ${d.id}, ${p.amount}, ${p.on})`;
      await logDeal(tx, d, "plan", String(v.length), c.user.id);
    });
    await notify(sql, c.ws.id);
    return { ok: v.length ? "Plan saved. The owner is reminded on each date" : "Plan removed" };
  });
}
const today = (tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
export async function dealStory(id: string) {
  return act("agent", async (c) => {
    const { ws } = c, [d] = await sql`select d.id, d.contact_id from deals d join contacts c on c.id = d.contact_id where d.id = ${uuid(id)} and d.workspace_id = ${ws.id} and ${seesDeal(c)}`;
    if (!d) throw new UserError("Deal not found.");
    const events = await sql`select e.id, e.kind, e.detail, e.at, u.name as by from deal_events e left join users u on u.id = e.by_user where e.deal_id = ${d.id} order by e.id desc limit 50`;
    const paid = await sql`select p.id, p.amount, p.received_on::text as on, p.note, u.name as by, (${can(c.role, "admin")} or (p.by_user = ${c.user.id} and p.at > now() - interval '1 day')) as mine from payments p left join users u on u.id = p.by_user where p.deal_id = ${d.id} order by p.received_on desc, p.at desc`;
    const persons = await sql`select c.id, c.name, c.wa_id, c.username, x.role, x.main, (select v.id from conversations v where v.contact_id = c.id and ${seesChat(c)} order by v.last_message_at desc limit 1) as chat, own.id as own, own.title as own_title
      from (select contact_id, '' as role, true as main, created_at from deals where id = ${d.id} union all select contact_id, role, false, created_at from deal_people where deal_id = ${d.id}) x join contacts c on c.id = x.contact_id
      left join lateral (select o.id, o.title from deals o join stages s on s.id = o.stage_id where o.contact_id = c.id and not x.main and s.kind = 'open' order by o.created_at desc limit 1) own on true order by x.main desc, x.created_at`;
    return { data: { people: cloak(c, persons), paid: [...paid], worked: [...(await workedOn(sql, ws.id, d.contact_id, d.id))], events: [...events] } };
  });
}
const ROLE = z.string().trim().max(40, "Use up to 40 characters.");
/** Adds someone else to a deal, or changes who they are. */
export async function linkPerson(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const d = await paying(c, str(f, "id")), role = ROLE.parse(str(f, "role")), [p] = await sql`select c.id, c.name from contacts c where c.id = ${uuid(str(f, "contact"))} and c.workspace_id = ${c.ws.id} and ${seesContact(c)}`;
    if (!p) throw new UserError("Contact not found.");
    if (p.id === d.contact_id) throw new UserError("The deal is already theirs.");
    await sql.begin(async (tx) => {
      await tx`select 1 from deals where id = ${d.id} for update`;
      const [{ n }] = await tx`select count(*)::int as n from deal_people where deal_id = ${d.id} and contact_id <> ${p.id}`;
      if (n >= 10) throw new UserError("A deal can have up to 10 more people.");
      await tx`insert into deal_people (workspace_id, deal_id, contact_id, role) values (${c.ws.id}, ${d.id}, ${p.id}, ${role}) on conflict (deal_id, contact_id) do update set role = excluded.role`;
      await logDeal(tx, d, "person", `${p.name || "Someone"}${role ? `, ${role}` : ""}`, c.user.id);
    });
    // Two parents, one counsellor. Their open chats go to whoever has the deal, if this person may pass them on.
    if (f.get("follow") === "on" && d.owner_id) {
      const chats = await sql`select id from conversations where workspace_id = ${c.ws.id} and contact_id = ${p.id} and status = 'open'`, r = await sql.begin((tx) => passMany(tx, c, chats.map((x) => x.id as string), { userId: d.owner_id!, transfer: true, note: () => "On the same deal" })).catch((e) => { if (e instanceof UserError) return e.message; throw e; });
      await notify(sql, c.ws.id);
      if (typeof r === "string") return { ok: `Added to the deal. Their chat stays where it is. ${r}` };
      return { ok: r.passed ? "Added to the deal, and their chat goes to its owner" : "Added to the deal. Their chat stays where it is" };
    }
    await notify(sql, c.ws.id);
    return { ok: "Added to the deal" };
  });
}
export async function unlinkPerson(id: string, contact: string) {
  return act("agent", async (c) => {
    const d = await paying(c, id), [p] = await sql`delete from deal_people x using contacts c where c.id = x.contact_id and x.deal_id = ${d.id} and x.contact_id = ${uuid(contact)} returning c.name`;
    if (p) await logDeal(sql, d, "person_off", p.name || "Someone", c.user.id);
    await notify(sql, c.ws.id);
    return { ok: "Taken off the deal. Their chat stays" };
  });
}
/** Shows the payment reminder word for word, then sends it when someone presses Send. */
export async function askToPay(id: string, contact: string, send = false, again = false) {
  return act("agent", async (c) => {
    const d = await paying(c, id), [to] = await sql<Contact[]>`select c.* from contacts c where c.id = ${uuid(contact)} and (c.id = ${d.contact_id} or c.id in (select contact_id from deal_people where deal_id = ${d.id}))`;
    if (!to) throw new UserError("That person isn't on this deal any more.");
    if (d.kind === "lost") throw new UserError("This deal is lost.");
    const r = await sql.begin((tx) => payAsk(tx, c.ws, d.id, to, { id: c.user.id, sees: seesChat(c, tx) }, send === true, again === true));
    return { ok: r.sent ? "Reminder sent" : "", data: r };
  });
}
export async function findContacts(q: string) {
  return act("agent", async (c) => {
    if (!(await mayTry(c, q))) throw new UserError("Too many searches by number. Wait 15 minutes, or search by name.");
    if (hidesNumbers(c) && /\d{5}/.test(q.replace(/\D/g, ""))) await record(c, "searched", { detail: q.trim().slice(0, 100), within: 30 });
    const { ws } = c, like = `%${q.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&")}%`;
    return { data: cloak(c, await sql`select c.id, c.name, c.wa_id, c.username from contacts c where c.workspace_id = ${ws.id} and ${seesContact(c)} and (name ilike ${like} or ${matchesNumber(c, q)} or username ilike ${like}) order by name, id limit 20`) };
  });
}
export async function saveGame(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const n = z.coerce.number("Enter whole numbers.").int("Enter whole numbers.").min(0, "Points can't be negative.").max(1000, "Use 1,000 points or fewer.");
    const g = z.object({ win: n, assist: n, rescue: n, cover: n, reply: n }).parse(Object.fromEntries(["win", "assist", "rescue", "cover", "reply"].map((k) => [k, str(f, k)])));
    const goal = str(f, "team_goal") ? z.coerce.number().int().min(1).max(100000).parse(str(f, "team_goal")) : null;
    await sql`update games set ${sql({ ...g, team_goal: goal, prize: str(f, "prize").slice(0, 200), enabled: !!f.get("enabled"), open_ranks: !!f.get("open_ranks") })} where workspace_id = ${ws.id}`;
    return { ok: "Saved" };
  });
}

/** From a chat: remember to come back to this customer. Uses their open deal, or starts one, so it shows up with every other follow-up. */
export async function remindMe(conversationId: string, on: string, note: string, replace = false, deal?: string) {
  return act("agent", async (c) => {
    const { ws, user } = c, day = z.iso.date("Choose a date.").parse(on), what = z.string().max(300).parse(note).trim();
    if ((await sql`select 1 where ${day}::date < (now() at time zone ${ws.timezone})::date`).length) throw new UserError("Choose today or a later day.");
    const [v] = await sql`select v.contact_id, c.name, c.username, c.wa_id from conversations v join contacts c on c.id = v.contact_id where v.id = ${uuid(conversationId)} and v.workspace_id = ${ws.id} and ${seesChat(c)}`;
    if (!v) throw new UserError("Conversation not found.");
    const r = await sql.begin(async (tx) => {
      await tx`select 1 from contacts where id = ${v.contact_id} for update`;
      // After a sale there is still work to do, so a won deal takes the follow-up when nothing is open.
      let [d] = await tx<(DealRow & { due: string | null; follow_up_note: string })[]>`select d.*, d.follow_up_on::text as due from deals d join stages s on s.id = d.stage_id where ${deal ? tx`d.id = ${uuid(deal)} and` : tx``} d.id in (select id from deals where contact_id = ${v.contact_id} union all select deal_id from deal_people where contact_id = ${v.contact_id}) and d.workspace_id = ${ws.id} and s.kind in ('open','won') order by (s.kind = 'open') desc, (coalesce(d.owner_id, d.won_by) = ${user.id}) desc nulls last, d.moved_at desc limit 1 for update of d`;
      const whose = d && (d.owner_id ?? d.won_by), old = d?.due && { on: d.due, note: d.follow_up_note };
      if (deal && !d) throw new UserError("That deal has moved. Close this and try again.");
      // Putting off your own follow-up that has come up is everyday work. Any other date someone chose is never replaced without asking.
      const mineNow = whose === user.id && old && old.on <= today(ws.timezone) && (!what || !old.note || what === old.note);
      if (old && !replace && !mineNow && (old.on !== day || (what && what !== old.note))) return { has: { ...old, title: d.title, who: whose && whose !== user.id ? (await tx`select name from users where id = ${whose}`)[0].name.split(" ")[0] : null } };
      if (!d) {
        const [first] = await tx`select id from stages where workspace_id = ${ws.id} and kind = 'open' order by position limit 1`;
        if (!first) throw new UserError("Add a stage to the pipeline first.");
        d = await createDeal(tx, { wsId: ws.id, contactId: v.contact_id, stageId: first.id, title: v.name || v.username || (v.wa_id ? `Enquiry ending ${v.wa_id.slice(-4)}` : "New enquiry"), by: user.id, ownerId: user.id }) as typeof d;
      }
      await tx`update deals set follow_up_on = ${day}, follow_up_note = ${what || (d.due ? d.follow_up_note : "") || ""}, owner_id = coalesce(owner_id, won_by, ${user.id}) where id = ${d.id}`;
      await logDeal(tx, d, "follow_up", `${day}${what ? `: ${what}` : ""}`, user.id);
      const to = d.owner_id ?? d.won_by;
      return { owner: to && to !== user.id ? (await tx`select name from users where id = ${to}`)[0].name.split(" ")[0] as string : null };
    });
    if ("has" in r) return { ok: "", data: r };
    const { owner } = r;
    await notify(sql, ws.id);
    return { ok: owner ? `It's on ${owner}'s dashboard that day, because ${owner} owns the deal` : "It's on your dashboard that day" };
  });
}
/** Gives several stuck deals a next step, a new owner, or both. */
export async function moveOn(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const { ws, user } = c, ids = z.array(z.uuid()).min(1, "Choose at least one deal.").max(200).parse(f.getAll("deal")), to = str(f, "to") ? uuid(str(f, "to")) : null, on = z.union([z.literal(""), z.iso.date("Choose a date.")]).parse(str(f, "on")) || null;
    if (!to && !on) throw new UserError("Choose who takes them, a follow-up day, or both.");
    if (on && (await sql`select 1 where ${on}::date < (now() at time zone ${ws.timezone})::date`).length) throw new UserError("Choose today or a later day.");
    const boss = can(c.role, "admin") || c.leads.length > 0;
    if (to && !boss) throw new UserError("Only an admin or a group lead can give deals to someone else.");
    const [who] = to ? await sql`select u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} and m.user_id = ${to}` : [];
    if (to && !who) throw new UserError("Choose someone in this workspace.");
    const n = await sql.begin(async (tx) => {
      const rows = await tx<DealRow[]>`select d.* from deals d join stages s on s.id = d.stage_id join contacts c on c.id = d.contact_id where d.id = any(${ids}::uuid[]) and d.workspace_id = ${ws.id} and s.kind = 'open' and ${seesDeal(c)} ${boss ? sql`` : sql`and d.owner_id = ${user.id}`} order by d.id for update of d`;
      for (const d of rows) {
        await tx`update deals set owner_id = coalesce(${to}, owner_id), follow_up_on = coalesce(${on}::date, follow_up_on) where id = ${d.id}`;
        if (to && to !== d.owner_id) await logDeal(tx, d, "owner", who.name, user.id);
        if (on) await logDeal(tx, d, "follow_up", on, user.id);
      }
      if (to && to !== user.id && rows.length) await alertUsers(tx, ws.id, undefined, [to], `${user.name.split(" ")[0]} gave you ${rows.length} ${rows.length === 1 ? "deal" : "deals"} to follow up`);
      return rows.length;
    });
    await notify(sql, ws.id);
    return { ok: `${n} ${n === 1 ? "deal" : "deals"} updated${n < ids.length ? `. ${ids.length - n} had changed already` : ""}` };
  });
}
/** What each person aims to win this month. Empty removes the target. */
export async function saveTargets(_: Result, f: FormData) {
  return act("admin", async (c) => {
    const rows = [...f.entries()].filter(([k]) => k.startsWith("t:")).map(([k, v]) => ({ id: uuid(k.slice(2)), v: String(v).trim() ? z.coerce.number("Enter a number.").positive("Use an amount above zero, or leave it empty.").max(1e12).parse(String(v)) : null }));
    await sql.begin(async (tx) => { for (const r of rows) await tx`update memberships set target = ${r.v} where workspace_id = ${c.ws.id} and user_id = ${r.id}`; });
    return { ok: "Targets saved" };
  });
}
