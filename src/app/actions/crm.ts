"use server";
import { mergeContacts, planMerge } from "@/lib/merge";
import { headerFile } from "@/lib/templates";
import { redirect } from "next/navigation";
import { z } from "zod";
import { hidesNumbers, openChat, record, seesContact } from "@/lib/access";
import { alertAdmins } from "@/lib/routing";
import { act, str, uuid, type Result } from "@/lib/action";
import { can } from "@/lib/auth";
import { countReach, sendAgain, type Audience } from "@/lib/broadcasts";
import { sql, type Json } from "@/lib/db";
import { notify } from "@/lib/events";
import { emitConsent } from "@/lib/outgoing-webhooks";
import { checkImport, readImport, runImport } from "@/lib/import";
import { UserError } from "@/lib/outbound";
import { erase } from "@/lib/person";
import type { Template } from "@/lib/types";
import { normalizePhone, parseTags } from "@/lib/util";

const OptIn = z.enum(["unknown", "opted_in", "opted_out"]);
export async function saveContact(_: Result, f: FormData) {
  return act("agent", async (ctx) => {
    const { ws, user } = ctx, id = str(f, "id"), hidden = !!id && hidesNumbers(ctx);
    const c = z.object({ name: z.string().max(200), email: z.union([z.literal(""), z.email("Enter a valid email.")]), company: z.string().max(200), notes: z.string().max(5000), lead_source: z.string().max(80), opt_in: OptIn })
      .parse({ name: str(f, "name"), email: str(f, "email"), company: str(f, "company"), notes: str(f, "notes"), lead_source: str(f, "lead_source"), opt_in: str(f, "opt_in") || "unknown" });
    const typed = str(f, "timezone"), [known] = typed ? await sql`select name from pg_timezone_names where lower(name) = lower(${typed.replace(/ /g, "_")}) limit 1` : [];
    if (typed && !known) throw new UserError("Choose a time zone from the list, such as Asia/Dubai.");
    const timezone: string | null = known?.name ?? null;
    const phoneText = hidden ? "" : str(f, "phone");
    const phone = phoneText ? normalizePhone(phoneText, ws.dial_code) : null;
    if (phoneText && !phone) throw new UserError("Enter the phone number with country code, for example 91 98765 43210.");
    const tags = parseTags(str(f, "tags"));
    if (!id) {
      if (!phone) throw new UserError("Enter a phone number.");
      await sql`insert into contacts (workspace_id, name, wa_id, email, company, notes, lead_source, timezone, tags, opt_in, opt_in_at, opt_in_source, created_by)
        values (${ws.id}, ${c.name}, ${phone}, ${c.email || null}, ${c.company || null}, ${c.notes}, ${c.lead_source}, ${timezone}, ${tags}, ${c.opt_in}, ${c.opt_in === "unknown" ? null : new Date()}, ${c.opt_in === "unknown" ? null : "Added by team"}, ${user.id})`;
      return { ok: "Contact added" };
    }
    // Only the customer can take back their own STOP. The team can still correct a choice the team made.
    const opened = z.record(z.string(), z.string()).catch({}).parse(JSON.parse(str(f, "was") || "{}")), flat = (t: string) => t.replace(/\r\n/g, "\n").trim();
    /** True for a field this person left alone. Then the record keeps what it has now, which may be newer. */
    const same = (k: string) => k in opened && flat(opened[k]) === flat(str(f, k)), col = (k: string, v: any) => (same(k) ? sql`${sql(k)}` : sql`${v}`);
    const before = parseTags(opened.tags ?? ""), dropped = before.filter((t) => !tags.includes(t));
    const [was] = await sql`select opt_in, opt_in_source from contacts where id = ${uuid(id)} and workspace_id = ${ws.id}`;
    if (was && same("opt_in")) c.opt_in = was.opt_in;
    if (was?.opt_in === "opted_out" && c.opt_in !== "opted_out" && !["Changed by team", "Added by team", "API"].includes(was.opt_in_source)) throw new UserError("This customer opted out themselves. They can join again by sending START.");
    // Changing who a chat goes to could send one customer's messages to another, so it takes an admin and is written down.
    const [old] = await sql`select wa_id, wa_user_id, exists (select 1 from messages m join conversations v on v.id = m.conversation_id where v.contact_id = contacts.id) as talked from contacts where id = ${uuid(id)} and workspace_id = ${ws.id}`;
    const keep = hidden || same("phone"), moved = !keep && !!old?.wa_id && old.wa_id !== phone;
    if (moved && old.talked && !can(ctx.role, "admin")) throw new UserError("You've already chatted on this number, so only an admin can change it. If they have a new number, add it as a new contact.");
    const [r] = await sql`update contacts c set name = ${col("name", c.name)}, wa_id = ${keep ? sql`wa_id` : phone}, wa_proven = wa_proven and ${!moved}, email = ${col("email", c.email || null)}, company = ${col("company", c.company || null)}, notes = ${col("notes", c.notes)}, lead_auto = lead_auto and lead_source = ${col("lead_source", c.lead_source)}, lead_source = ${col("lead_source", c.lead_source)}, ${f.has("timezone") && !same("timezone") ? sql`timezone = ${timezone},` : sql``} tags = ${same("tags") ? sql`tags` : "tags" in opened ? sql`(select coalesce(array_agg(distinct t), '{}') from unnest(tags || ${tags.filter((t) => !before.includes(t))}::text[]) t where not t = any(${dropped}::text[]))` : tags},
        ${same("opt_in") ? sql`opt_in = opt_in` : sql`opt_in_at = case when opt_in <> ${c.opt_in} then now() else opt_in_at end, opt_in_source = case when opt_in <> ${c.opt_in} then 'Changed by team' else opt_in_source end, opt_in = ${c.opt_in}`}
      where c.id = ${uuid(id)} and c.workspace_id = ${ws.id} and ${seesContact(ctx)} and (${keep} or ${phone}::text is not null or wa_user_id is not null) returning id`;
    if (!r) throw new UserError(phone || keep ? "Contact not found." : "Enter a phone number.");
    if (was.opt_in !== c.opt_in) await emitConsent(sql, ws.id, id);
    if (moved) await record(ctx, "changed", { contact: id, detail: `Phone number, from one ending ${old.wa_id.slice(-4)}${phone ? ` to one ending ${phone.slice(-4)}` : ""}` });
    return { ok: "Contact saved" };
  });
}
export async function deleteContact(id: string) {
  return act("admin", async (c) => { const r = await erase(c, uuid(id)); await notify(sql, c.ws.id); return { ok: r.files ? `Deleted, along with ${r.files} ${r.files === 1 ? "file" : "files"}` : "Deleted" }; });
}
/** What joining two records would do. */
export async function checkJoin(keep: string, gone: string) {
  return act("admin", async ({ ws }) => ({ data: await planMerge(sql, ws.id, uuid(keep), uuid(gone)) }));
}
export async function joinContacts(keep: string, gone: string) {
  return act("admin", async (c) => { const r = await mergeContacts(c, uuid(keep), uuid(gone)); return { ok: "Joined into one customer", data: r.chat }; });
}
/** Joining can't be undone, so only an admin does it. Whoever notices can say so. */
export async function suggestJoin(conversation: string) {
  return act("agent", async (c) => {
    const v = await openChat(c, uuid(conversation)), [who] = await sql`select coalesce(nullif(name, ''), 'A customer') as name from contacts where id = ${v.contact_id}`;
    await alertAdmins(sql, c.ws.id, `${c.user.name} thinks ${who.name} is on here twice. Open the chat to join the records`, v.id);
    return { ok: "Your admins have been told" };
  });
}
export async function importContacts(_: Result, f: FormData) {
  return act("admin", async (c) => {
    const file = f.get("file");
    if (!(file instanceof File) || !file.size) throw new UserError("Choose a CSV file.");
    const read = readImport(await file.text()), optIn = f.get("opted_in") === "on";
    if (f.get("check") === "1") return { ok: "", data: await checkImport(c.ws, read) };
    const n = await runImport(c, read, file.name, optIn);
    await record(c, "imported", { detail: `${n.added + n.updated} contacts${n.deals ? ` and ${n.deals} deals` : ""} from "${file.name.slice(0, 80)}"${optIn ? ". Confirmed they agreed to marketing" : ""}` });
    return { ok: `${n.added} added, ${n.updated} updated${n.deals ? `, ${n.deals} ${n.deals === 1 ? "deal" : "deals"} brought across` : ""}${n.bad ? `, ${n.bad} skipped for an invalid phone number` : ""}` };
  });
}

const days = z.number().int().min(1).max(3650).optional();
const Filter = z.object({ tags: z.array(z.string().max(40)).max(30).optional(), wrote: days, quiet: days, bought: z.enum(["yes", "no"]).optional(), source: z.string().max(80).optional(), gap: days });
const readFilter = (raw: string): Audience => { try { return Filter.parse(JSON.parse(raw)); } catch { throw new UserError("Choose the audience again."); } };
export async function countAudience(a: Audience) {
  return act("admin", async ({ ws }) => ({ data: { all: await countReach(sql, ws.id, { ...Filter.parse(a), gap: undefined, everyone: true }), now: await countReach(sql, ws.id, Filter.parse(a)) } }));
}
export async function saveSegment(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const name = z.string().min(1, "Name this audience.").max(60).parse(str(f, "name")), { gap: _gap, ...a } = readFilter(str(f, "filter"));
    await sql`insert into segments (workspace_id, name, filter) values (${ws.id}, ${name}, ${sql.json(a as Json)}) on conflict (workspace_id, name) do update set filter = excluded.filter`;
    return { ok: "Audience saved" };
  });
}
export async function deleteSegment(id: string) { return act("admin", async ({ ws }) => { await sql`delete from segments where id = ${uuid(id)} and workspace_id = ${ws.id}`; return { ok: "Audience removed. Broadcasts that used it aren't affected." }; }); }
export async function createBroadcast(_: Result, f: FormData) {
  return act("admin", async ({ ws, user }) => {
    const name = z.string().min(1, "Give the broadcast a name.").max(120).parse(str(f, "name"));
    const [t] = await sql<Template[]>`select * from templates where id = ${uuid(str(f, "template"))} and workspace_id = ${ws.id}`;
    if (!t || t.status !== "APPROVED" || !(t.supported || t.header)) throw new UserError("Choose an approved template.");
    const vars = f.getAll("var").map((v) => String(v).trim()).slice(0, t.variable_count);
    if (vars.length < t.variable_count || vars.some((v) => !v)) throw new UserError("Fill in every template variable.");
    const { tags = [], ...filter } = readFilter(str(f, "filter"));
    if (!(await countReach(sql, ws.id, { ...filter, tags }))) throw new UserError("No opted-in contacts match this audience.");
    const [line] = await sql`select id from numbers where id = ${uuid(str(f, "number"))} and workspace_id = ${ws.id} and active`;
    if (!line) throw new UserError("Choose a number to send from.");
    const when = str(f, "when") ? new Date(str(f, "when")) : new Date();
    if (Number.isNaN(when.getTime())) throw new UserError("Choose a valid date and time.");
    const hold = str(f, "hold") ? z.coerce.number().int().min(0).max(1000).parse(str(f, "hold")) : null;
    const media = await headerFile(ws.id, t, f.get("file"));
    await sql`insert into broadcasts (workspace_id, name, template_id, variables, audience_tags, filter, scheduled_at, number_id, created_by, hold_late, file, file_name, file_mime)
      values (${ws.id}, ${name}, ${t.id}, ${sql.json(vars as Json)}, ${tags}, ${sql.json(filter as Json)}, ${when < new Date() ? new Date() : when}, ${line.id}, ${user.id}, ${hold}, ${media?.file ?? null}, ${media?.name ?? null}, ${media?.mime ?? null})`;
    redirect("/broadcasts");
  });
}
export async function retryBroadcast(id: string) {
  return act("admin", async ({ ws }) => { const n = await sql.begin((tx) => sendAgain(tx, ws.id, uuid(id))); return { ok: `Sending again to ${n} ${n === 1 ? "person" : "people"}` }; });
}
/** Stops waiting for the team, for the rest of this broadcast. */
export async function sendAnyway(id: string) {
  return act("admin", async ({ ws }) => {
    const [b] = await sql`update broadcasts set hold_late = null, holding = null, resume_at = null where id = ${uuid(id)} and workspace_id = ${ws.id} and holding is not null and status = 'scheduled' returning id`;
    if (!b) throw new UserError("This broadcast already changed. Refresh to see its status.");
    return { ok: "Sending the rest now" };
  });
}
export async function controlBroadcast(id: string, to: "running" | "paused" | "canceled") {
  return act("admin", async ({ ws }) => {
    const from = { running: ["paused"], paused: ["running"], canceled: ["scheduled", "running", "paused"] }[z.enum(["running", "paused", "canceled"]).parse(to)];
    // Resuming goes back through the scheduler, which restarts the sender.
    const [b] = await sql`update broadcasts set status = ${to === "running" ? "scheduled" : to}, problem = null, resume_at = null, holding = null, resumed_at = case when ${to === "running"} then now() else resumed_at end where id = ${uuid(id)} and workspace_id = ${ws.id} and status in ${sql(from)} returning id`;
    if (!b) throw new UserError("This broadcast already changed. Refresh to see its status.");
    return { ok: `Broadcast ${to === "running" ? "resumed" : to}` };
  });
}
