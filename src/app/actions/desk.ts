"use server";
import { z } from "zod";
import { mayPlan, openChat, seesChat } from "@/lib/access";
import { act, str, uuid, type Result } from "@/lib/action";
import { assist } from "@/lib/ai";
import { can, type Ctx } from "@/lib/auth";
import { BULK, closeMany, passMany } from "@/lib/bulk";
import { sql } from "@/lib/db";
import { alertUsers, notify } from "@/lib/events";
import { UserError } from "@/lib/outbound";
import { toMins, type Hours } from "@/lib/hours";
import { handover, isReachable } from "@/lib/routing";
import { continueOn, moveAll } from "@/lib/move";
import type { PhoneLine, Template } from "@/lib/types";

const own = (c: Ctx, id: string) => openChat(c, uuid(id));
export async function passOn(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const { ws, user } = c, v = await own(c, str(f, "conversation"));
    const [kind, id] = str(f, "to").split(":");
    if (!id) throw new UserError("Choose who to hand over to.");
    await sql.begin((tx) => handover(tx, v, { ...(kind === "team" ? { teamId: uuid(id) } : { userId: uuid(id) }), note: str(f, "note").slice(0, 1000), transfer: f.get("mode") === "transfer", by: user.id }));
    return { ok: "Handed over" };
  });
}
/** Opens the most urgent waiting chat for this person. On a shared screen that includes the chats of colleagues who locked it and left, after their own. From an open chat it goes on to the one after it, so a chat can be left for later. */
export async function nextChat(from?: string) {
  return act("agent", async (c) => {
    const { ws, user } = c, all = (await sql`select v.id from conversations v where v.workspace_id = ${ws.id} and ${seesChat(c)} and v.status = 'open' and v.waiting_since is not null and (v.needs_human or not v.ai_on or not ${ws.ai_enabled})
      and (v.assignee_id = ${user.id} or v.assignee_id is null or v.escalated_at is not null ${user.desk ? sql`or exists (select 1 from memberships m where m.workspace_id = v.workspace_id and m.user_id = v.assignee_id and not ${isReachable(sql)})` : sql``}) order by (v.assignee_id = ${user.id}) desc nulls last, v.target_at, v.id limit 200`).map((v) => v.id as string);
    const here = from ? all.indexOf(from) : -1, id = all[(here + 1) % all.length];
    return { ok: !id ? "Nobody is waiting for you" : id === from ? "This is the only one waiting for you" : "", data: id === from ? undefined : id };
  });
}
/** End of a shift: passes the chosen chats on with a note each, then goes Away. Customers keep their owner and their promised time. */
export async function finishShift(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const { ws, user } = c, [kind, id] = str(f, "to").split(":"), chats = f.getAll("chat").map(uuid);
    if (chats.length && !id) throw new UserError("Choose who takes over.");
    if (kind === "user" && id === user.id) throw new UserError("Choose someone else to take over.");
    await sql.begin(async (tx) => {
      if (chats.length) await passMany(tx, c, chats, { ...(kind === "team" ? { teamId: uuid(id) } : { userId: uuid(id) }), note: (x) => str(f, `note:${x}`).slice(0, 1000), mine: true });
      await tx`update memberships set available = false where workspace_id = ${ws.id} and user_id = ${user.id}`;
      await notify(tx, ws.id);
    });
    return { ok: chats.length ? `${chats.length} ${chats.length === 1 ? "chat" : "chats"} passed on. You're Away now.` : "You're Away now." };
  });
}
const plural = (n: number) => `${n} ${n === 1 ? "chat" : "chats"}`;
function picked(f: FormData) {
  const ids = [...new Set(f.getAll("chat").map(uuid))];
  if (!ids.length) throw new UserError("Choose at least one chat.");
  if (ids.length > BULK) throw new UserError(`Choose at most ${BULK} chats at a time.`);
  return ids;
}
export async function passChats(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const ids = picked(f), [kind, id] = str(f, "to").split(":");
    if (!id) throw new UserError("Choose who takes over.");
    const r = await sql.begin((tx) => passMany(tx, c, ids, { ...(kind === "team" ? { teamId: uuid(id) } : { userId: uuid(id) }), transfer: f.get("transfer") === "on", note: () => str(f, "note").slice(0, 1000) }));
    const left = ids.length - r.passed;
    return { ok: `${plural(r.passed)} handed over${left ? `. ${left} ${left === 1 ? "was" : "were"} left where they were: already there, closed, or nobody else is free` : ""}` };
  });
}
export async function closeChats(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const ids = picked(f), r = await sql.begin((tx) => closeMany(tx, c, ids, f.get("waiting") === "on"));
    return { ok: `${plural(r.closed)} closed${r.kept ? `. ${r.kept} left open because the customer is waiting` : ""}` };
  });
}
export async function setAvailable(on: boolean, userId?: string, endLeave = false) {
  return act("agent", async (c) => {
    const { ws, user } = c, id = userId ? uuid(userId) : user.id;
    if (!(await mayPlan(c, id))) throw new UserError("Only an admin or their group's lead can change someone else's status.");
    // Leave wins over the switch, so switching on without ending it would look right and do nothing.
    if (on && endLeave) await sql`update absences set ends_at = now() where workspace_id = ${ws.id} and user_id = ${id} and now() between starts_at and ends_at and starts_at < now()`;
    if (on && (await sql`select 1 from absences where workspace_id = ${ws.id} and user_id = ${id} and now() < ends_at and now() >= starts_at`).length) throw new UserError("That leave hasn't ended. End it first.");
    const [m] = await sql`update memberships set available = ${!!on} where workspace_id = ${ws.id} and user_id = ${id} returning 1`;
    if (!m) throw new UserError("You aren't a member of this workspace, so chats are never assigned to you.");
    if (id !== user.id) await alertUsers(sql, ws.id, undefined, [id], `${user.name} set you to ${on ? "Available" : "Away"}`);
    await notify(sql, ws.id);
    return { ok: on ? "Available for chats" : "Away. Waiting chats are moving to colleagues." };
  });
}
/** Weekly hours for one or more people. They switch Available on and off at those times. */
export async function saveHours(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const who = z.array(z.uuid()).min(1, "Choose at least one person.").max(500).parse(f.getAll("user"));
    const hours: Hours = Array.from({ length: 7 }, (_, d) => {
      if (f.get(`on${d}`) !== "on") return null;
      const a = toMins(str(f, `from${d}`)), b = toMins(str(f, `to${d}`));
      if (a === null || b === null) throw new UserError("Choose when each working day starts and ends.");
      if (a === b) throw new UserError("A working day can't start and end at the same time.");
      return [a, b];
    });
    const set = hours.some(Boolean) ? sql.json(hours as any) : null;
    const rows = await sql`update memberships set hours = ${set}, shift_on = ${set ? sql`in_hours(${set}::jsonb, ${ws.timezone}, now())` : null} where workspace_id = ${ws.id} and user_id = any(${who}::uuid[]) returning 1`;
    if (rows.length !== new Set(who).size) throw new UserError("Someone you chose isn't in this workspace any more. Close this and try again.");
    await notify(sql, ws.id);
    return { ok: set ? "Hours saved. They apply from the next start or end" : "Hours removed" };
  });
}
export async function saveLeave(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const { ws, user } = c, who = str(f, "user") ? uuid(str(f, "user")) : user.id, cover = str(f, "cover") ? uuid(str(f, "cover")) : null;
    if (!(await mayPlan(c, who))) throw new UserError("Only an admin or their group's lead can add leave for someone else.");
    const a = new Date(str(f, "starts")), b = new Date(str(f, "ends"));
    if (Number.isNaN(+a) || Number.isNaN(+b)) throw new UserError("Choose when the leave starts and ends.");
    if (b <= a) throw new UserError("Leave must end after it starts.");
    if (cover === who) throw new UserError("Choose someone else to cover.");
    const n = await sql`select 1 from memberships where workspace_id = ${ws.id} and user_id in ${sql([who, ...(cover ? [cover] : [])])}`;
    if (n.length !== (cover ? 2 : 1)) throw new UserError("That person isn't in this workspace.");
    await sql`insert into absences (workspace_id, user_id, starts_at, ends_at, cover_id) values (${ws.id}, ${who}, ${a}, ${b}, ${cover})`;
    if (who !== user.id) await alertUsers(sql, ws.id, undefined, [who], `${user.name} added leave for you. Check the dates on your dashboard`);
    if (cover) await alertUsers(sql, ws.id, undefined, [cover], "You were named as cover for a colleague's leave");
    const [{ n: visits }] = await sql`select count(*)::int as n from bookings where workspace_id = ${ws.id} and user_id = ${who} and kind = 'visit' and status in ('waiting','confirmed','change') and at between ${a} and ${b}`;
    return { ok: visits ? `Leave saved. ${visits} ${visits === 1 ? "visit falls" : "visits fall"} in that time. Give ${visits === 1 ? "it" : "them"} to someone else under Bookings.` : "Leave saved" };
  });
}
export async function deleteLeave(id: string) {
  return act("agent", async (c) => {
    const [a] = await sql`select user_id from absences where id = ${uuid(id)} and workspace_id = ${c.ws.id}`;
    if (a && !(await mayPlan(c, a.user_id))) throw new UserError("Only an admin or their group's lead can remove someone else's leave.");
    if (a) await sql`delete from absences where id = ${uuid(id)} and workspace_id = ${c.ws.id}`;
    return { ok: "Leave removed" };
  });
}
/** Summary and draft for whoever just picked up the chat. Nothing is sent. */
export async function catchUp(id: string) {
  return act("agent", async (c) => {
    const { ws } = c, v = await own(c, id);
    try { return { ok: "", data: await assist(ws, v.id) }; } catch (e) { console.error(e); throw new UserError("The AI could not help with this chat right now. You can still reply yourself."); }
  });
}
/** Opens the same customer's chat on a working number, keeping the same owner and handler. */
export async function switchNumber(id: string) {
  return act("agent", async (c) => {
    const { ws, user } = c, v = await own(c, id);
    if ((await sql`select 1 from numbers where id = ${v.number_id} and active and health = 'ok'`).length) throw new UserError("This number works again, so you can answer here.");
    // A colleague may already have this customer on another number, in a chat this person can't open. It must stay theirs.
    const [to] = await sql<PhoneLine[]>`select * from numbers n where workspace_id = ${ws.id} and id <> ${v.number_id} and active and health = 'ok'
      and not exists (select 1 from conversations v where v.number_id = n.id and v.contact_id = ${v.contact_id} and (${seesChat(c)}) is not true) order by (team_id = ${v.team_id}) desc, is_default desc, created_at limit 1`;
    if (!to) throw new UserError("There is no other working number you can use for this customer. Ask an admin.");
    const next = await sql.begin((tx) => continueOn(tx, v, to, user.id));
    return { ok: `Continuing from ${to.label}`, data: next };
  });
}
/** A number is down with customers waiting on it. Each one hears from another number, through an approved template, and keeps their place in the queue. */
export async function moveWaiting(_: Result, f: FormData) {
  return act("admin", async (c) => {
    const { ws, user } = c, from = uuid(str(f, "from"));
    const [to] = await sql<PhoneLine[]>`select * from numbers where id = ${uuid(str(f, "to"))} and workspace_id = ${ws.id} and id <> ${from} and active and health = 'ok'`;
    if (!to) throw new UserError("Choose a number that works.");
    const [t] = await sql<Template[]>`select * from templates where id = ${uuid(str(f, "template"))} and workspace_id = ${ws.id}`;
    if (!t || t.status !== "APPROVED" || !t.supported) throw new UserError("Choose an approved template.");
    const vars = f.getAll("var").map((x) => String(x).trim()).slice(0, t.variable_count);
    if (vars.length < t.variable_count || vars.some((x) => !x)) throw new UserError("Fill in every blank in the template.");
    const { moved, failed } = await moveAll(sql, ws.id, from, to, t, vars, user.id);
    await notify(sql, ws.id);
    return { ok: `${moved} ${moved === 1 ? "customer" : "customers"} moved to ${to.label}${failed ? `. ${failed} couldn't be moved and are still on the old number` : ""}` };
  });
}

const mins = (what: string) => z.coerce.number(`Enter ${what} in minutes.`).int().min(1, `${what} must be at least 1 minute.`).max(1440, `${what} can be up to 24 hours.`);
export async function saveTeam(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const t = z.object({ name: z.string().min(1, "Name the group.").max(60), a: mins("First reply"), b: mins("Next replies"), c: mins("Cover time"), clock: z.enum(["hours", "always"]), hold: z.string().max(1000) })
      .parse({ name: str(f, "name"), a: str(f, "first_reply_mins"), b: str(f, "next_reply_mins"), c: str(f, "cover_mins"), clock: str(f, "clock"), hold: str(f, "holding_message") });
    const id = str(f, "id") ? uuid(str(f, "id")) : null, over = str(f, "overflow") ? uuid(str(f, "overflow")) : null, people = f.getAll("member").map(uuid);
    if (over) { const [o] = await sql`select 1 from teams where id = ${over} and workspace_id = ${ws.id}`; if (!o || over === id) throw new UserError("Choose a different overflow group."); }
    await sql.begin(async (tx) => {
      const v = { name: t.name, first_reply_mins: t.a, next_reply_mins: t.b, cover_mins: t.c, clock: t.clock, holding_message: t.hold, overflow_team_id: over, prefer_online: f.get("prefer_online") === "on", sign_replies: f.get("sign_replies") === "on", ask_solved: f.get("ask_solved") === "on" };
      const [row] = id ? await tx`update teams set ${tx(v)} where id = ${id} and workspace_id = ${ws.id} returning id` : await tx`insert into teams ${tx({ ...v, workspace_id: ws.id })} returning id`;
      if (!row) throw new UserError("That group no longer exists.");
      await tx`delete from team_members where team_id = ${row.id}`;
      const leads = f.getAll("lead").map(uuid);
      if (people.length) await tx`insert into team_members (team_id, workspace_id, user_id, lead) select ${row.id}, workspace_id, user_id, user_id = any(${leads}::uuid[]) from memberships where workspace_id = ${ws.id} and user_id in ${tx(people)}`;
    });
    return { ok: "Group saved" };
  });
}
export async function deleteTeam(id: string) {
  return act("admin", async ({ ws }) => {
    await sql.begin(async (tx) => {
      const [t] = await tx`select is_default from teams where id = ${uuid(id)} and workspace_id = ${ws.id}`;
      const [d] = await tx`select id, name from teams where workspace_id = ${ws.id} and is_default`;
      if (!t) throw new UserError("That group no longer exists.");
      if (t.is_default) throw new UserError("Keep the main group. Everything else falls back to it.");
      await tx`update numbers set team_id = ${d.id} where team_id = ${id}`;
      await tx`update conversations set team_id = ${d.id} where team_id = ${id}`;
      await tx`delete from teams where id = ${id}`;
    });
    return { ok: "Group deleted. Its numbers and chats moved to the main group." };
  });
}
export async function saveNumber(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const label = z.string().min(1, "Give the number a name.").max(60).parse(str(f, "label")), team = uuid(str(f, "team")), owner = str(f, "owner") ? uuid(str(f, "owner")) : null, id = str(f, "id") ? uuid(str(f, "id")) : null;
    const [t] = await sql`select 1 from teams where id = ${team} and workspace_id = ${ws.id}`;
    if (!t) throw new UserError("Choose a group.");
    if (owner && !(await sql`select 1 from memberships where workspace_id = ${ws.id} and user_id = ${owner}`).length) throw new UserError("That person isn't in this workspace.");
    if (!id) {
      if (ws.wa_mode === "cloud") throw new UserError("Add the number in Meta, then press Refresh from Meta.");
      await sql`insert into numbers (workspace_id, label, team_id, owner_id) values (${ws.id}, ${label}, ${team}, ${owner})`;
      return { ok: "Number added" };
    }
    await sql.begin(async (tx) => {
      if (f.get("is_default") === "on") await tx`update numbers set is_default = false where workspace_id = ${ws.id} and id <> ${id}`;
      const [was] = await tx`select team_id from numbers where id = ${id} and workspace_id = ${ws.id} for update`;
      const [n] = await tx`update numbers set label = ${label}, team_id = ${team}, owner_id = ${owner}, is_default = is_default or ${f.get("is_default") === "on"} where id = ${id} and workspace_id = ${ws.id} returning id`;
      if (!n) throw new UserError("That number no longer exists.");
      // Chats follow the number to its new group, except those someone passed to another group. Customers keep the owner they already have.
      if (was.team_id !== team) await tx`update conversations set team_id = ${team} where number_id = ${id} and team_id = ${was.team_id}`;
      if (owner) await tx`update conversations set owner_id = ${owner} where number_id = ${id} and owner_id is null`;
    });
    return { ok: "Number saved" };
  });
}
