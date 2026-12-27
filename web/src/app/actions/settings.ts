"use server";
import { goLive, linkNumbers } from "@/lib/golive";
import { z } from "zod";
import { dropInvites, record, madeBy } from "@/lib/access";
import { act, guard, str, uuid, type Result } from "@/lib/action";
import { requireAgency, can } from "@/lib/auth";
import { encrypt, sha256, token } from "@/lib/crypto";
import { decide, logAi, spent } from "@/lib/ai";
import { AI_MODEL, AiError, brainOf, engineOf, modelFor, readKey, tryBrain, whyFailed, type Brain } from "@/lib/brains";
import { isProvider, modelOf, PROVIDERS, tierOf } from "@/lib/models";
import { aiUse, readCap } from "@/lib/agency";
import { addReady, guardsFor, READY, touches } from "@/lib/guards";
import { sql, type Db, type Json } from "@/lib/db";
import { UserError } from "@/lib/outbound";
import { resetLink } from "@/lib/reset";
import { aiTools } from "@/lib/tools";
import { assertPublicUrl } from "@/lib/outgoing-webhooks";
import { MAX_UPLOAD, removeFile, saveFile, sniffImage } from "@/lib/storage";
import type { Workspace } from "@/lib/types";
import { countVars, isHex, normalizePhone, parseTags } from "@/lib/util";
import { headerFile, pullTemplates } from "@/lib/templates";
import { retryMedia } from "@/lib/queue";
import { applyKit, copySetup, KITS } from "@/lib/verticals";
import { createTemplate, getNumber, listNumbers, registerNumber, subscribeApp, type MetaNumber } from "@/lib/whatsapp";

const Domain = z.union([z.literal(""), z.string().regex(/^(?=.{4,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/, "Enter a domain such as crm.brand.com, without https://")]);
export async function saveBranding(_: Result, f: FormData) {
  return act("admin", async ({ ws, user }) => {
    const name = z.string().min(1, "Enter a brand name.").max(60).parse(str(f, "brand_name"));
    const color = str(f, "brand_color");
    if (!isHex(color)) throw new UserError("Choose a colour like #d9480f.");
    // An address decides whose name every visitor sees there, so it's the company's to give out, and never the company's own.
    const domain = user.is_agency_admin ? Domain.parse(str(f, "domain").toLowerCase()) || null : ws.domain;
    if (domain && domain !== ws.domain && domain === (URL.canParse(process.env.APP_URL ?? "") ? new URL(process.env.APP_URL!).hostname : "")) throw new UserError("That's the address everyone signs in at. Use a different one for this brand.");
    let logo = f.get("remove_logo") === "1" ? null : ws.logo_file;
    const file = f.get("logo");
    if (file instanceof File && file.size) {
      if (file.size > 2 * 1024 * 1024) throw new UserError("Logos can be up to 2 MB.");
      const data = new Uint8Array(await file.arrayBuffer());
      if (!sniffImage(data)) throw new UserError("Upload a PNG, JPG or WebP logo.");
      logo = await saveFile("logos", data);
    }
    await sql`update workspaces set brand_name = ${name}, brand_color = ${color.toLowerCase()}, domain = ${domain}, logo_file = ${logo} where id = ${ws.id}`;
    return { ok: "Rebranded" };
  });
}
export async function saveBusiness(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const v = z.object({ currency: z.string().regex(/^[A-Z]{3}$/, "Use a three-letter currency code such as INR."), timezone: z.string(), start: z.coerce.number().int().min(0).max(23), end: z.coerce.number().int().min(1).max(24), rate: z.coerce.number().int().min(1).max(80), dial: z.string().regex(/^\d{0,4}$/, "Enter the country code as digits, such as 91.") })
      .parse({ currency: str(f, "currency").toUpperCase(), timezone: str(f, "timezone"), start: str(f, "hours_start"), end: str(f, "hours_end"), rate: str(f, "send_rate"), dial: str(f, "dial_code").replace(/^\+|^00/, "") });
    if (v.end === v.start) throw new UserError("Opening and closing time can't be the same. For all day, choose 00:00 to 24:00.");
    try { new Intl.DateTimeFormat("en", { timeZone: v.timezone }); new Intl.NumberFormat("en", { style: "currency", currency: v.currency }); } catch { throw new UserError("Enter a valid time zone such as Asia/Kolkata."); }
    const days = f.getAll("day").map(Number).filter((d) => d >= 0 && d <= 6);
    const reasons = [...new Set(str(f, "reasons").split(/[,\n]/).map((r) => r.trim().slice(0, 30)).filter(Boolean))].slice(0, 12);
    await sql`update workspaces set reasons = ${reasons}, currency = ${v.currency}, timezone = ${v.timezone}, dial_code = ${v.dial}, hours_start = ${v.start}, hours_end = ${v.end}, work_days = ${days}, send_rate = ${v.rate}, auto_create_deal = ${f.get("auto_create_deal") === "on"} where id = ${ws.id}`;
  });
}
export async function saveStages(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const ids = f.getAll("id").map(String), names = f.getAll("name").map((n) => String(n).trim()), kinds = z.array(z.enum(["open", "won", "lost"])).parse(f.getAll("kind"));
    if (names.some((n) => !n || n.length > 60)) throw new UserError("Every stage needs a name.");
    if (!kinds.includes("open")) throw new UserError("Keep at least one open stage for new enquiries.");
    await sql.begin(async (tx) => {
      const keep = ids.filter(Boolean).map(uuid);
      const gone = await tx`select s.id, s.name, (select count(*)::int from deals where stage_id = s.id) as n from stages s where workspace_id = ${ws.id} ${keep.length ? tx`and id not in ${tx(keep)}` : tx``}`;
      const busy = gone.find((s) => s.n);
      if (busy) throw new UserError(`Move the ${busy.n} deal(s) out of "${busy.name}" before removing it.`);
      if (gone.length) await tx`delete from stages where id in ${tx(gone.map((s) => s.id))}`;
      const turned = await tx`select s.id, s.name, s.kind from stages s where workspace_id = ${ws.id} and exists (select 1 from deals where stage_id = s.id)`;
      for (const s of turned) { const i = ids.indexOf(s.id); if (i >= 0 && kinds[i] !== s.kind) throw new UserError(`"${s.name}" has deals in it. Move them out before changing its type.`); }
      for (let i = 0; i < names.length; i++) {
        if (ids[i]) await tx`update stages set name = ${names[i]}, kind = ${kinds[i]}, position = ${i} where id = ${ids[i]} and workspace_id = ${ws.id}`;
        else await tx`insert into stages (workspace_id, name, kind, position) values (${ws.id}, ${names[i]}, ${kinds[i]}, ${i})`;
      }
    });
  });
}
export async function saveQuickReply(_: Result, f: FormData) {
  return act("agent", async ({ ws, role }) => {
    const v = z.object({ s: z.string().regex(/^[a-z0-9_-]{1,30}$/, "Shortcuts use lowercase letters, numbers, - and _."), b: z.string().min(1, "Write the reply.").max(4000) }).parse({ s: str(f, "shortcut").replace(/^\//, "").toLowerCase(), b: str(f, "body") });
    // Everyone sends these, so only an admin changes one that exists.
    if ((f.get("fresh") || !can(role, "admin")) && (await sql`select 1 from quick_replies where workspace_id = ${ws.id} and shortcut = ${v.s}`).length) throw new UserError(`/${v.s} is already used. Choose another shortcut.`);
    const x = f.get("file"), had = x instanceof File && x.size > 0;
    if (had && x.size > MAX_UPLOAD) throw new UserError("Files can be up to 16 MB.");
    if (had && v.b.length > 1024) throw new UserError("With a file, the text can be up to 1,024 characters.");
    const file = had ? await saveFile(ws.id, new Uint8Array(await x.arrayBuffer())) : null, [old] = await sql`select file from quick_replies where workspace_id = ${ws.id} and shortcut = ${v.s}`;
    // Saving the text again keeps the file. A new file takes the old one's place for everyone.
    await sql`insert into quick_replies (workspace_id, shortcut, body, file, file_name, file_mime) values (${ws.id}, ${v.s}, ${v.b}, ${file}, ${had ? x.name.slice(0, 200) : null}, ${had ? x.type || "application/octet-stream" : null})
      on conflict (workspace_id, shortcut) do update set body = excluded.body ${had ? sql`, file = excluded.file, file_name = excluded.file_name, file_mime = excluded.file_mime` : sql``}`;
    if (had && old?.file) await removeFile(old.file);
  });
}
export async function deleteQuickReply(id: string) { return act("admin", async ({ ws }) => { const [q] = await sql`delete from quick_replies where id = ${uuid(id)} and workspace_id = ${ws.id} returning file`; if (q?.file) await removeFile(q.file); return { ok: "Quick reply deleted" }; }); }

export async function saveWhatsApp(_: Result, f: FormData) {
  return act("admin", async ({ ws, user }) => {
    if (str(f, "wa_mode") === "simulator") {
      await sql`update workspaces set wa_mode = 'simulator' where id = ${ws.id}`;
      return { ok: "Simulator is on. No real messages are sent." };
    }
    const waba = z.string().regex(/^\d{5,30}$/, "WhatsApp Business Account ID is a long number from Meta's API Setup page.").parse(str(f, "waba_id"));
    const next: Workspace = { ...ws, wa_waba_id: waba,
      wa_token_enc: str(f, "token") ? encrypt(str(f, "token")) : ws.wa_token_enc, wa_app_secret_enc: str(f, "app_secret") ? encrypt(str(f, "app_secret")) : ws.wa_app_secret_enc };
    if (!next.wa_token_enc || !next.wa_app_secret_enc) throw new UserError("Enter the access token and the app secret.");
    // Prove the credentials work before switching real traffic to them.
    const list = await listNumbers(next);
    if (!list.length) throw new UserError("This business account has no phone numbers yet. Add one in Meta first.");
    await subscribeApp(next);
    await sql.begin(async (tx) => {
      await tx`update workspaces set wa_mode = 'cloud', wa_waba_id = ${waba}, wa_token_enc = ${next.wa_token_enc}, wa_app_secret_enc = ${next.wa_app_secret_enc}, hook_ok_at = null, hook_bad_at = null, hook_bad_n = 0 where id = ${ws.id}`;
      await goLive(tx, ws, user.id, list, f.get("clean") === "on");
    });
    // Practice templates were never approved by Meta, so the real list replaces them straight away.
    await pullTemplates(next).catch((e) => console.error("[templates]", (e as Error).message));
    // Files that couldn't be fetched with the old key get another chance.
    await retryMedia(sql, ws.id);
    const waiting = list.filter((n) => n.status === "PENDING").length;
    return { ok: waiting ? `Connected, but ${waiting} of ${list.length} numbers still need registering below.` : "Meta accepted the keys. Now send a WhatsApp message to your number to prove it arrives." };
  });
}
/** Turns the number on for the Cloud API. Verifying it in Meta isn't enough. */
export async function registerLine(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    if (ws.wa_mode !== "cloud") throw new UserError("Connect WhatsApp first.");
    const pin = z.string().regex(/^\d{6}$/, "The PIN has 6 digits.").parse(str(f, "pin"));
    const [n] = await sql`select id, label, phone_number_id from numbers where id = ${uuid(str(f, "id"))} and workspace_id = ${ws.id} and phone_number_id is not null`;
    if (!n) throw new UserError("Number not found.");
    await registerNumber(ws, n.phone_number_id, pin);
    const now = await getNumber(ws, n.phone_number_id);
    await linkNumbers(sql, ws.id, [now]);
    return { ok: now.status === "CONNECTED" ? `${n.label} is ready` : "Registered. Meta can take a few minutes to switch it on." };
  });
}
export async function refreshNumbers() {
  return act("admin", async ({ ws }) => {
    if (ws.wa_mode !== "cloud") throw new UserError("Connect WhatsApp first.");
    const list = await listNumbers(ws);
    await sql.begin((tx) => linkNumbers(tx, ws.id, list));
    return { ok: `${list.length} numbers checked` };
  });
}
export async function syncTemplates(): Promise<Result> {
  return act("admin", async ({ ws }) => {
    if (ws.wa_mode !== "cloud") throw new UserError("Connect WhatsApp to sync templates from Meta.");
    return { ok: `${await pullTemplates(ws)} templates synced` };
  });
}
export async function newTemplate(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const t = z.object({ name: z.string().regex(/^[a-z0-9_]{1,512}$/, "Template names use lowercase letters, numbers and underscores."), language: z.string().regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, "Use a language code such as en or hi."), category: z.enum(["MARKETING", "UTILITY"]), body: z.string().min(1, "Write the message.").max(1024, "Template text can be up to 1,024 characters.") })
      .parse({ name: str(f, "name"), language: str(f, "language"), category: str(f, "category"), body: str(f, "body") });
    const n = countVars(t.body);
    for (let i = 1; i <= n; i++) if (!t.body.includes(`{{${i}}}`)) throw new UserError("Number the variables in order: {{1}}, {{2}} and so on.");
    if (/^\s*\{\{\d+\}\}|\{\{\d+\}\}\s*$/.test(t.body)) throw new UserError("Meta rejects templates that start or end with a variable. Add some text around it.");
    // Meta wants a sample file through a separate upload, so real ones with a file are made in WhatsApp Manager and synced.
    const header = ws.wa_mode === "cloud" ? null : z.enum(["IMAGE", "VIDEO", "DOCUMENT"]).nullable().parse(str(f, "header") || null);
    if (ws.wa_mode === "cloud") await createTemplate(ws, { ...t, examples: Array.from({ length: n }, (_, i) => `Example ${i + 1}`) });
    await sql`insert into templates (workspace_id, name, language, category, status, body, variable_count, header, supported) values (${ws.id}, ${t.name}, ${t.language}, ${t.category}, ${ws.wa_mode === "cloud" ? "PENDING" : "APPROVED"}, ${t.body}, ${n}, ${header}, ${!header})`;
    return { ok: ws.wa_mode === "cloud" ? "Sent to Meta for review. Sync to see when it's approved." : "Template added" };
  });
}

/** Keeps one file with a template, so bookings, rules and reminders can use it too. */
export async function keepTemplateFile(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const [t] = await sql`select id, header, file from templates where id = ${uuid(str(f, "id"))} and workspace_id = ${ws.id} and header is not null`;
    if (!t) throw new UserError("Template not found.");
    const drop = f.get("remove") === "1", media = drop ? undefined : await headerFile(ws.id, { header: t.header, file: null }, f.get("file"));
    await sql`update templates set file = ${media?.file ?? null}, file_name = ${media?.name ?? null}, file_mime = ${media?.mime ?? null}, supported = ${!!media} where id = ${t.id}`;
    // Messages already sent may show the old one, so the sweep decides when it goes.
    if (t.file) await sql`insert into dead_files (name) values (${t.file}) on conflict do nothing`;
    return { ok: media ? "File kept. The template can now be used everywhere" : "File removed" };
  });
}
export async function saveAi(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    await sql`update workspaces set ai_enabled = ${f.get("ai_enabled") === "on"}, ai_instructions = ${str(f, "ai_instructions").slice(0, 20000)}, handoff_message = ${str(f, "handoff_message").slice(0, 1000)} where id = ${ws.id}`;
  });
}
/** Chooses who answers. Nothing changes until the new choice has passed a real test, so a typing mistake can't stop replies. */
export async function saveBrain(_: Result, f: FormData) {
  return act("admin", async ({ ws, user }) => {
    const provider = str(f, "provider"), id = str(f, "model"), typed = str(f, "ai_key");
    if (!isProvider(provider)) throw new UserError("Choose who provides the AI.");
    const m = modelOf(provider, id);
    if (!m) throw new UserError("Choose a model from the list.");
    if (tierOf(m) === "lighter" && f.get("lighter_ok") !== "on") throw new UserError(`${m.name} is less accurate. Tick the box to confirm, or choose a stronger model.`);
    // One saved key, and it only ever goes to the provider it was entered for.
    const same = provider === ws.ai_provider, own = same && engineOf(ws) === "own";
    const shared = !typed && !own && provider === "claude" && !!process.env.ANTHROPIC_API_KEY;
    if (shared && id !== AI_MODEL() && !user.is_agency_admin) throw new UserError("To choose another model, add your own key. The shared key uses the standard one.");
    const key = typed ? readKey(provider, typed) : own ? brainOf(ws)!.key : shared ? process.env.ANTHROPIC_API_KEY! : null;
    if (!key) throw new UserError(`Paste your ${PROVIDERS[provider].keyName}.`);
    const brain: Brain = { provider, model: id, key };
    let t;
    try { t = await tryBrain(brain); } catch (e) {
      await logAi(ws, { engine: id, action: "test", reason: "Connection test failed", ...spent(e) });
      if (!(e instanceof AiError)) console.error("[ai] connection test:", e);
      throw new UserError(`Nothing was changed, because ${whyFailed(e)}.${e instanceof AiError && e.message ? ` They said: ${e.message.slice(0, 200)}` : ""}`);
    }
    await logAi(ws, { engine: id, action: "test", reason: t.ok ? "Connection test" : "Connection test failed", input: t.input, output: t.output });
    if (!t.ok) throw new UserError(`Nothing was changed. ${m.name} answered, but did not pass the look-up test. Try again, or choose a stronger model.`);
    await sql`update workspaces set ai_provider = ${provider}, ai_model = ${shared && id === AI_MODEL() ? null : id}, ai_key_enc = ${shared ? null : typed ? encrypt(key) : ws.ai_key_enc} where id = ${ws.id}`;
    return { ok: `Tested and saved. ${m.name} answers from now on` };
  });
}
/** Forgets the brand's key. Replies go back to the shared key, or to saved answers only. */
export async function removeBrain() {
  return act("admin", async ({ ws }) => { await sql`update workspaces set ai_provider = 'claude', ai_model = null, ai_key_enc = null where id = ${ws.id}`; return { ok: "Key removed" }; });
}
export async function saveFaq(_: Result, f: FormData) {
  return act("admin", async ({ ws, user }) => {
    const v = z.object({ q: z.string().min(1, "Write the question.").max(500), a: z.string().min(1, "Write the answer.").max(4000) }).parse({ q: str(f, "question"), a: str(f, "answer") });
    const id = str(f, "id");
    if (id) await sql`update faqs set question = ${v.q}, answer = ${v.a} where id = ${uuid(id)} and workspace_id = ${ws.id}`;
    else await sql`insert into faqs (workspace_id, question, answer) values (${ws.id}, ${v.q}, ${v.a})`;
    const run = str(f, "run");
    if (/^\d{1,18}$/.test(run)) await sql`update ai_runs set verdict = 'fixed', checked_by = ${user.id}, checked_at = now() where id = ${run} and workspace_id = ${ws.id}`;
    return { ok: "Answer saved" };
  });
}
/** Marks one AI decision as looked at. "Fixed" means someone wrote or changed an answer because of it. */
export async function checkRun(id: string, verdict: "fine" | "fixed") {
  return act("admin", async ({ ws, user }) => {
    if (!/^\d{1,18}$/.test(id) || !["fine", "fixed"].includes(verdict)) throw new UserError("That answer can't be found.");
    await sql`update ai_runs set verdict = ${verdict}, checked_by = ${user.id}, checked_at = now() where id = ${id} and workspace_id = ${ws.id}`;
    return { ok: "" };
  });
}
export async function deleteFaq(id: string) { return act("admin", async ({ ws }) => { await sql`delete from faqs where id = ${uuid(id)} and workspace_id = ${ws.id}`; return { ok: "Answer deleted" }; }); }
/** Shows what the AI would do with a question, without messaging anyone. */
export async function tryAi(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const q = z.string().min(1, "Type a customer question.").max(2000).parse(str(f, "question"));
    const faqs = await sql<{ question: string; answer: string }[]>`select question, answer from faqs where workspace_id = ${ws.id} and answer not like '[Add%' order by created_at, id`;
    const phone = normalizePhone(str(f, "phone"), ws.dial_code) || null;
    let r;
    const free = (await aiUse(sql, ws)).over;
    try { r = await decide(ws, faqs, [{ direction: "in", body: q, kind: "text" }], { phone, tools: free ? [] : await aiTools(ws.id, phone), free, guards: await guardsFor(sql, ws.id) }); } catch (e) { await logAi(ws, { engine: modelFor(ws), action: "test", reason: "Test failed", ...spent(e) }); if (!(e instanceof AiError)) console.error("[ai] try it:", e); throw new UserError(`No answer, because ${whyFailed(e)}.${e instanceof AiError && e.message ? ` They said: ${e.message.slice(0, 200)}` : ""}`); }
    await logAi(ws, { engine: r.engine, action: "test", reason: r.reason, input: r.input, output: r.output });
    return { ok: "", data: { ...r, reply: r.reply || r.say || "" } };
  });
}

const Actions = z.array(z.discriminatedUnion("type", [
  z.object({ type: z.literal("send_text"), text: z.string().trim().min(1, "Write the message to send.").max(4000) }),
  z.object({ type: z.literal("send_buttons"), text: z.string().trim().min(1, "Write the message to send.").max(1024), buttons: z.array(z.string().trim().min(1, "Every button needs a label.").max(20, "Button labels can be up to 20 characters.")).min(1, "Add at least one button.").max(3, "WhatsApp allows up to three buttons.") }),
  z.object({ type: z.literal("send_template"), template_id: z.uuid("Choose a template."), variables: z.array(z.string().trim().min(1, "Fill in every template variable.")).max(20) }),
  z.object({ type: z.literal("add_tag"), tag: z.string().trim().toLowerCase().min(1, "Enter a tag.").max(40) }),
  z.object({ type: z.literal("handoff") }),
])).min(1, "Add at least one action.").max(6);
export async function saveAutomation(input: { id?: string; name: string; trigger: string; keywords: string; delay_hours: number; actions: unknown }) {
  return act("admin", async ({ ws }) => {
    const v = z.object({ name: z.string().trim().min(1, "Name the rule.").max(100), trigger: z.enum(["first_message", "keyword", "outside_hours", "no_reply"]), delay_hours: z.coerce.number().int().min(1, "Wait at least 1 hour.").max(720), actions: Actions }).parse(input);
    const keywords = parseTags(String(input.keywords ?? ""));
    if (v.trigger === "keyword" && !keywords.length) throw new UserError("Add at least one keyword.");
    if (v.trigger === "no_reply" && v.delay_hours >= 24 && v.actions.some((a) => a.type === "send_text" || a.type === "send_buttons")) throw new UserError("After 24 hours WhatsApp only allows approved templates. Use a template, or a shorter wait.");
    for (const a of v.actions) if (a.type === "send_template") {
      const [t] = await sql`select variable_count, supported, status from templates where id = ${a.template_id} and workspace_id = ${ws.id}`;
      if (!t?.supported || t.status !== "APPROVED") throw new UserError("Choose an approved template.");
      if (a.variables.length !== t.variable_count) throw new UserError("Fill in every template variable.");
    }
    const actions = sql.json(v.actions as unknown as Json);
    if (input.id) await sql`update automations set name = ${v.name}, trigger = ${v.trigger}, keywords = ${keywords}, delay_hours = ${v.delay_hours}, actions = ${actions} where id = ${uuid(input.id)} and workspace_id = ${ws.id}`;
    else await sql`insert into automations (workspace_id, name, trigger, keywords, delay_hours, actions) values (${ws.id}, ${v.name}, ${v.trigger}, ${keywords}, ${v.delay_hours}, ${actions})`;
    return { ok: "Rule saved" };
  });
}
export async function toggleAutomation(id: string, on: boolean) { return act("admin", async ({ ws }) => { await sql`update automations set enabled = ${!!on} where id = ${uuid(id)} and workspace_id = ${ws.id}`; return { ok: on ? "Rule is on" : "Rule is off" }; }); }
export async function deleteAutomation(id: string) { return act("admin", async ({ ws }) => { await sql`delete from automations where id = ${uuid(id)} and workspace_id = ${ws.id}`; return { ok: "Rule deleted" }; }); }

const RoleZ = z.enum(["owner", "admin", "agent"]);
export async function invite(_: Result, f: FormData) {
  return act("admin", async (c) => {
    const { ws, role } = c;
    const email = z.email("Enter a valid email.").parse(str(f, "email").toLowerCase()), r = RoleZ.parse(str(f, "role"));
    if (r === "owner" && role !== "owner") throw new UserError("Only an owner can add another owner.");
    if ((await sql`select 1 from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} and lower(u.email) = ${email}`).length) throw new UserError("They're already on the team. Change their role in the list.");
    const t = token(24);
    const [team] = str(f, "team") ? await sql`select id from teams where id = ${uuid(str(f, "team"))} and workspace_id = ${ws.id}` : [];
    await sql`insert into invites (token_hash, workspace_id, email, role, team_id, expires_at, made_by) values (${sha256(t)}, ${ws.id}, ${email}, ${r}, ${team?.id ?? null}, now() + interval '7 days', ${c.user.id})`;
    await record(c, "invited", { detail: `${email} as ${r}` });
    return { ok: "Invite created", data: `/invite/${t}` };
  });
}
export async function setRole(userId: string, to: string) {
  return act("admin", async (c) => {
    const { ws, role } = c;
    await sql.begin(async (tx) => {
      const rows = await tx`select user_id, role from memberships where workspace_id = ${ws.id} for update`;
      const m = rows.find((r) => r.user_id === uuid(userId));
      if (!m) throw new UserError("That person isn't in this workspace.");
      if ((m.role === "owner" || to === "owner") && !can(role, "owner")) throw new UserError("Only an owner can change owners.");
      if (m.role === "owner" && to !== "owner" && rows.filter((r) => r.role === "owner").length === 1) throw new UserError("Keep at least one owner.");
      await tx`update memberships set role = ${RoleZ.parse(to)} where workspace_id = ${ws.id} and user_id = ${userId}`;
      await dropInvites(tx, ws.id, uuid(userId));
    });
    const [who] = await sql`select name from users where id = ${userId}`;
    await record(c, "role", { detail: `${who.name} is now ${to}` });
    const left = to === "agent" ? await madeBy(sql, ws.id, userId) : 0;
    return { ok: left ? `Role updated. ${left} ${left === 1 ? "API key or webhook" : "API keys and webhooks"} they made still ${left === 1 ? "works" : "work"}. Check Settings, Developers` : "Role updated" };
  });
}
export async function passwordLink(_: Result, f: FormData) {
  return act("admin", async (c) => {
    const r = await resetLink(c.ws.id, uuid(str(f, "user")), c.user.id);
    await record(c, "password_link", { detail: r.name });
    return { ok: "Link created", data: r.path };
  });
}
export async function revokeInvite(id: string) { return act("admin", async ({ ws }) => { await sql`delete from invites where id = ${uuid(id)} and workspace_id = ${ws.id}`; return { ok: "Invite revoked" }; }); }

export async function createApiKey(_: Result, f: FormData) {
  return act("admin", async (c) => {
    const { ws } = c, name = z.string().min(1, "Name the key.").max(60).parse(str(f, "name")), key = `crm_${token(30)}`;
    await sql`insert into api_keys (workspace_id, name, key_hash, hint, made_by) values (${ws.id}, ${name}, ${sha256(key)}, ${key.slice(-4)}, ${c.user.id})`;
    await record(c, "api_key", { detail: `Created ${name}` });
    return { ok: "Key created", data: key };
  });
}
export async function deleteApiKey(id: string) { return act("admin", async (c) => { const [k] = await sql`delete from api_keys where id = ${uuid(id)} and workspace_id = ${c.ws.id} returning name`; if (k) await record(c, "api_key", { detail: `Deleted ${k.name}` }); return { ok: "Key deleted" }; }); }
export async function addWebhook(_: Result, f: FormData) {
  return act("admin", async (c) => {
    const { ws } = c;
    const url = z.url("Enter a full URL, starting with https://").parse(str(f, "url"));
    try { await assertPublicUrl(url); } catch (e) { throw new UserError(e instanceof Error && e.message.startsWith("Webhook") ? e.message : "That host name could not be found."); }
    const secret = token(24);
    await sql`insert into webhook_endpoints (workspace_id, url, secret_enc, made_by) values (${ws.id}, ${url}, ${encrypt(secret)}, ${c.user.id})`;
    await record(c, "webhook", { detail: `Added ${new URL(url).host}` });
    return { ok: "Webhook added", data: secret };
  });
}
export async function deleteWebhook(id: string) { return act("admin", async (c) => { const [e] = await sql`delete from webhook_endpoints where id = ${uuid(id)} and workspace_id = ${c.ws.id} returning url`; if (e) await record(c, "webhook", { detail: `Deleted ${new URL(e.url).host}` }); return { ok: "Webhook deleted" }; }); }

export async function createWorkspace(_: Result, f: FormData) {
  await requireAgency();
  return guard(async () => {
    const v = z.object({ name: z.string().min(1, "Enter the brand's name.").max(60), slug: z.string().regex(/^[a-z0-9-]{2,40}$/, "Use lowercase letters, numbers and dashes for the sign-in name."), vertical: z.string().refine((k) => k.startsWith("copy:") || Object.hasOwn(KITS, k), "Choose a starter kit."), color: z.string().refine(isHex, "Choose a colour.") })
      .parse({ name: str(f, "name"), slug: str(f, "slug"), vertical: str(f, "vertical"), color: str(f, "color") });
    const from = v.vertical.startsWith("copy:") ? uuid(v.vertical.slice(5)) : null;
    if (from && !(await sql`select 1 from workspaces where id = ${from}`).length) throw new UserError("That brand no longer exists.");
    const cap = readCap(str(f, "cap"));
    const r = await sql.begin(async (tx) => {
      const [w] = await tx`insert into workspaces (name, slug, brand_name, brand_color, ai_cap) values (${v.name}, ${v.slug}, ${v.name}, ${v.color}, ${cap}) returning id`;
      if (from) return copySetup(tx, from, w.id);
      await applyKit(tx, w.id, v.vertical);
    });
    return { ok: `${v.name} is ready${r?.rules ? `. Check the wording of its rules, then switch them on` : ""}${r?.left ? `. ${r.left} ${r.left === 1 ? "rule needs" : "rules need"} their own message templates, so add ${r.left === 1 ? "it" : "them"} again` : ""}` };
  });
}
export async function setWorkspaceActive(id: string, active: boolean) {
  await requireAgency();
  return guard(async () => { await sql`update workspaces set active = ${!!active} where id = ${uuid(id)}`; return { ok: active ? "Brand reactivated" : "Brand suspended" }; });
}

export async function saveGuard(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const v = z.object({ name: z.string().min(1, "Name the topic.").max(80), reply: z.string().max(1000), checks: z.enum(["both", "draft"]) }).parse({ name: str(f, "name"), reply: str(f, "reply"), checks: str(f, "checks") });
    const phrases = [...new Set(str(f, "phrases").split(/[,\n]/).map((p) => p.trim()).filter(Boolean))].slice(0, 100);
    if (phrases.some((p) => p.length > 60)) throw new UserError("Keep each word or phrase under 60 characters.");
    if (phrases.some((p) => p.replace(/[^\p{L}\p{M}\p{N}]/gu, "").length < 2)) throw new UserError("Each word needs at least two letters.");
    if (v.checks === "both" && !phrases.length) throw new UserError("Add at least one word to look for.");
    if (touches(v.reply, phrases)) throw new UserError("Your reply uses one of the words you listed. Reword it, so customers aren't given the thing you want to avoid.");
    const id = str(f, "id");
    if (id) await sql`update guards set name = ${v.name}, phrases = ${phrases}, reply = ${v.reply}, checks = ${v.checks} where id = ${uuid(id)} and workspace_id = ${ws.id}`;
    else await sql`insert into guards (workspace_id, name, phrases, reply, checks) values (${ws.id}, ${v.name}, ${phrases}, ${v.reply}, ${v.checks})`;
    return { ok: "Topic saved" };
  });
}
export async function addReadyGuard(key: string) { return act("admin", async ({ ws }) => { if (!Object.hasOwn(READY, key)) throw new UserError("That topic isn't available."); await addReady(sql, ws.id, key); return { ok: "Topic added. Check the wording." }; }); }
export async function deleteGuard(id: string) { return act("admin", async ({ ws }) => { await sql`delete from guards where id = ${uuid(id)} and workspace_id = ${ws.id}`; return { ok: "Topic removed" }; }); }
