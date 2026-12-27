/** Opens every address outside the pages: signed out, as an agent, as another brand's owner, and as someone who may. Then the ways a stranger could misuse them. */
import assert from "node:assert/strict";
import { createHmac, createVerify, generateKeyPairSync } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { NextRequest } from "next/server";
import { choosePassword, login } from "../src/app/actions/auth";
import { switchNumber } from "../src/app/actions/desk";
import { sendReply } from "../src/app/actions/inbox";
import { encrypt, hashPassword, hmac, sha256 } from "../src/lib/crypto";
import { base32, beginCodes, codeAt, confirmCodes, stepNow } from "../src/lib/codes";
import { sql } from "../src/lib/db";
import { fcmAccount, sendApp } from "../src/lib/fcm";
import { pushAlert } from "../src/lib/push";
import { saveFile } from "../src/lib/storage";
import { network } from "../src/lib/util";
import { applyKit } from "../src/lib/verticals";
import { proxy } from "../src/proxy";
import { Gone, head, jar } from "./fakes/next";

if (!process.env.DATABASE_URL?.includes("crm_test")) throw new Error("Refusing to run: DATABASE_URL must point at a crm_test database.");
const API = "../src/app/api/", PW = "correct horse battery", used = new Set<string>();
interface Brand { ws: string; line: string; team: string; boss: string; priya: string; rahul: string; contact: string; chat: string; photo: string }
let a: Brand, b: Brand, company: string;
const one = async (q: any) => (await q)[0];
const as = async (user: string | null, ws?: string) => { jar.clear(); if (!user) return; const t = crypto.randomUUID(); await sql`insert into sessions (token_hash, user_id, workspace_id, expires_at) values (${sha256(t)}, ${user}, ${ws ?? null}, now() + interval '1 day')`; jar.set("crm_session", t); };
/** Calls a route the way the server would. */
async function open(path: string, params: Record<string, string> = {}, o: RequestInit & { query?: string } = {}) {
  used.add(path); const mod = await import(`${API}${path}/route`);
  return (await mod[o.method ?? "GET"](new Request(`http://localhost:3200/api/${path}${o.query ?? ""}`, { ...o, ...(o.body ? { duplex: "half" } : {}) } as RequestInit), { params: Promise.resolve(params) })) as Response;
}
async function brand(slug: string): Promise<Brand> {
  const { id: ws } = await one(sql`insert into workspaces (name, slug, brand_name, ai_enabled) values (${slug}, ${slug}, ${slug}, false) returning id`); await sql.begin((tx) => applyKit(tx, ws, "clinic"));
  const add = async (n: string, role: string) => { const u = await one(sql`insert into users (email, name, password_hash) values (${`${n}@${slug}.example`}, ${`${n} ${slug}`}, ${await hashPassword(PW)}) returning id`); await sql`insert into memberships (workspace_id, user_id, role) values (${ws}, ${u.id}, ${role})`; return u.id as string; };
  const boss = await add("boss", "owner"), priya = await add("priya", "agent"), rahul = await add("rahul", "agent"), line = await one(sql`select id, team_id from numbers where workspace_id = ${ws}`);
  const p = await one(sql`insert into contacts (workspace_id, name, wa_id) values (${ws}, ${`Customer of ${slug}`}, ${`9198${slug.length}0001111`}) returning id`), v = await one(sql`insert into conversations (workspace_id, contact_id, number_id, team_id, owner_id, assignee_id, last_inbound_at) values (${ws}, ${p.id}, ${line.id}, ${line.team_id}, ${priya}, ${priya}, now()) returning id`);
  const m = await one(sql`insert into messages (workspace_id, conversation_id, direction, sender, kind, body, media_file, media_mime) values (${ws}, ${v.id}, 'in', 'customer', 'image', 'secret words', ${await saveFile(ws, Buffer.from("photo-bytes"))}, 'image/jpeg') returning id`);
  return { ws, line: line.id, team: line.team_id, boss, priya, rahul, contact: p.id, chat: v.id, photo: m.id };
}
before(async () => {
  await sql.unsafe("drop schema public cascade; create schema public;");
  for (const f of (await readdir("migrations")).filter((x) => x.endsWith(".sql")).sort()) await sql.unsafe(await readFile(`migrations/${f}`, "utf8"));
  a = await brand("alpha"); b = await brand("beta");
  company = (await one(sql`insert into users (email, name, password_hash, is_agency_admin) values ('company@example.com', 'Company', 'x', true) returning id`)).id;
});
after(() => sql.end({ timeout: 5 }));

test("lists to download: only that brand's admin, and only that brand's customers", async () => {
  for (const [path, params] of [["contacts/export", {}], ["deals/export", {}], ["reasons/export", {}], ["figures/[what]", { what: "replies" }], ["contacts/[id]/export", { id: a.contact }]] as const) {
    await as(null); assert.ok([401, 403].includes((await open(path, params)).status), `${path} signed out`);
    await as(a.priya, a.ws); assert.equal((await open(path, params)).status, 403, `${path} as an agent`);
    await as(b.boss, b.ws); const theirs = await open(path, params); assert.ok(!(await theirs.text()).includes("Customer of alpha"), `${path} gave another brand's customer away`); if (path.includes("[id]")) assert.equal(theirs.status, 404);
    await as(a.boss, a.ws); const mine = await open(path, params), text = await mine.text(); assert.equal(mine.status, 200, path); assert.match(mine.headers.get("content-disposition")!, /^attachment/); if (/^contacts/.test(path)) assert.match(text, /Customer of alpha/);
  }
  assert.equal((await sql`select 1 from access_log where workspace_id = ${a.ws} and kind = 'exported'`).length, 5, "each download is on record");
  await as(a.boss, a.ws); assert.equal((await open("figures/[what]", { what: "secrets" })).status, 404); assert.equal((await open("figures/[what]", { what: "won" }, { query: "?from=2026-02-01&to=nonsense" })).status, 400);
});
test("everything of a brand: company admins only, not even the brand's owner", async () => {
  for (const [who, ws] of [[null], [a.priya, a.ws], [a.boss, a.ws]] as const) { await as(who, ws); assert.equal((await open("takeout/[id]", { id: a.ws })).status, 403); }
  await as(company); assert.equal((await open("takeout/[id]", { id: "x" })).status, 404); const r = await open("takeout/[id]", { id: a.ws }); assert.equal(r.status, 200); assert.ok((await r.arrayBuffer()).byteLength > 1000);
});
test("a customer's file: people who may open the chat, nobody else", async () => {
  const get = () => open("media/[id]", { id: a.photo });
  await as(null); assert.equal((await get()).status, 401); await as(b.boss, b.ws); assert.equal((await get()).status, 404); await as(a.boss, a.ws); assert.equal((await open("media/[id]", { id: "../../etc/passwd" })).status, 404);
  await sql`update workspaces set visibility = 'own' where id = ${a.ws}`; await as(a.rahul, a.ws); assert.equal((await get()).status, 404, "a colleague's private chat"); await sql`update workspaces set visibility = 'all' where id = ${a.ws}`;
  await as(a.priya, a.ws); const r = await get(); assert.equal(await r.text(), "photo-bytes"); assert.equal(r.headers.get("content-type"), "image/jpeg"); assert.match(r.headers.get("content-disposition")!, /^inline/);
});
test("a file can't pretend to be a picture and run as a page", async () => {
  await as(a.priya, a.ws);
  for (const bad of ["image/png,text/html", "image/pngx", "text/html", "image/svg+xml", "audio/x+html", "video/mp4 , text/html", "IMAGE/PNG,TEXT/HTML;x", "application/xhtml+xml"]) {
    await sql`update messages set media_mime = ${bad} where id = ${a.photo}`; const r = await open("media/[id]", { id: a.photo });
    assert.equal(r.headers.get("content-type"), "application/octet-stream", bad); assert.match(r.headers.get("content-disposition")!, /^attachment/, bad); assert.match(r.headers.get("content-security-policy")!, /sandbox/); assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  }
  await sql`update messages set media_mime = 'audio/ogg; codecs=opus' where id = ${a.photo}`; assert.equal((await open("media/[id]", { id: a.photo })).headers.get("content-type"), "audio/ogg", "voice notes still play");
  // And the odd type is not kept in the first place.
  const file = new File(["<script>1</script>"], "x.png"); Object.defineProperty(file, "type", { value: "image/png,text/html" });
  const f = new FormData(); f.set("conversation", a.chat); f.set("body", ""); const get = f.get.bind(f); f.get = (k: string) => (k === "file" ? file : get(k)); const r = await sendReply(null, f); assert.ok(!r?.error, r?.error);
  assert.equal((await one(sql`select media_mime from messages where conversation_id = ${a.chat} and media_name = 'x.png'`)).media_mime, "application/octet-stream");
});
test("saved replies and logos: the right brand, and never a page", async () => {
  const q = await one(sql`insert into quick_replies (workspace_id, shortcut, body, file, file_name, file_mime) values (${a.ws}, 'menu', '', ${await saveFile(a.ws, Buffer.from("menu"))}, 'menu.html', 'text/html') returning id`);
  await as(null); assert.equal((await open("saved/[id]", { id: q.id })).status, 401); await as(b.boss, b.ws); assert.equal((await open("saved/[id]", { id: q.id })).status, 404);
  await as(a.priya, a.ws); const r = await open("saved/[id]", { id: q.id }); assert.equal(await r.text(), "menu"); assert.equal(r.headers.get("content-type"), "application/octet-stream"); assert.match(r.headers.get("content-disposition")!, /^attachment/);
  await as(null); assert.equal((await open("logo/[id]", { id: a.ws })).status, 404); await sql`update workspaces set logo_file = ${await saveFile(a.ws, Buffer.from("<svg onload=alert(1)>"))} where id = ${a.ws}`; assert.equal((await open("logo/[id]", { id: a.ws })).headers.get("content-type"), "application/octet-stream"); await sql`update workspaces set logo_file = null where id = ${a.ws}`;
});
test("live updates: signed in only, and another brand hears nothing", async () => {
  await as(null); assert.equal((await open("events")).status, 401); await as(b.boss, b.ws); assert.equal((await open("events", {}, { query: "?check" })).status, 204);
  const stop = new AbortController(), r = await open("events", {}, { signal: stop.signal }), from = r.body!.getReader(), read = async () => new TextDecoder().decode((await from.read()).value); assert.match(await read(), /beat/);
  await sql.notify("crm", JSON.stringify({ w: a.ws, c: a.chat })); await sql.notify("crm", JSON.stringify({ w: b.ws, c: b.chat })); const heard = await read(); assert.match(heard, new RegExp(b.chat)); assert.ok(!heard.includes(a.chat)); stop.abort();
});
test("health tells strangers nothing, and a shared screen's session ends", async () => {
  await as(null); assert.deepEqual(await (await open("health")).json(), { database: true, worker: false }); assert.equal((await open("health", {}, { query: "?web" })).status, 200);
  assert.equal((await open("desk", {}, { method: "POST" })).status, 401); await as(a.priya, a.ws); assert.equal((await open("desk", {}, { method: "DELETE" })).status, 204); assert.equal(jar.has("crm_session"), false);
});
test("the API: no key, a wrong key, and another brand's key", async () => {
  const key = "crm_test_key"; await sql`insert into api_keys (workspace_id, name, key_hash, hint) values (${b.ws}, 'k', ${sha256(key)}, 'key')`; const auth = { authorization: `Bearer ${key}` };
  for (const path of ["v1/messages", "v1/contacts", "v1/deals", "v1/bookings"]) for (const h of [{}, { authorization: "Bearer nope" }] as Record<string, string>[]) assert.equal((await open(path, {}, { method: "POST", headers: h, body: "{}" })).status, 401, path);
  assert.ok(!(await (await open("v1/messages", {}, { headers: auth })).text()).includes(a.chat)); assert.equal((await open("v1/messages", {}, { method: "POST", headers: auth, body: JSON.stringify({ contact_id: a.contact, text: "hi" }) })).status, 422);
  assert.equal((await open("v1/messages", {}, { method: "POST", headers: auth, body: "not json" })).status, 400); assert.equal((await open("v1/messages", {}, { method: "POST", headers: auth, body: "x".repeat(1024 * 1024 + 1) })).status, 413);
});
test("webhooks: a huge request is cut off early, and an unsigned one does nothing", async () => {
  let given = 0; const endless = () => new ReadableStream<Uint8Array>({ pull(c) { given++; c.enqueue(new Uint8Array(1024 * 1024)); } });
  await sql`update workspaces set shopify_secret_enc = ${encrypt("shh")}, wa_mode = 'cloud', wa_app_secret_enc = ${encrypt("app")} where id = ${a.ws}`; await sql`update numbers set phone_number_id = '777' where id = ${a.line}`;
  assert.equal((await open("webhooks/whatsapp", {}, { method: "POST", body: endless() })).status, 413); assert.ok(given < 10, `read ${given} MB`);
  given = 0; assert.equal((await open("webhooks/shopify/[ws]", { ws: a.ws }, { method: "POST", body: endless() })).status, 413); assert.ok(given < 10);
  given = 0; assert.equal((await open("webhooks/shopify/[ws]", { ws: crypto.randomUUID() }, { method: "POST", body: endless() })).status, 401); assert.ok(given < 3, "a made-up brand isn't read at all");
  assert.equal((await open("webhooks/whatsapp", {}, { method: "POST", headers: { "content-length": "999999999" }, body: "{}" })).status, 413);
  const body = JSON.stringify({ entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: "777" }, messages: [{ from: "15550009999", id: "wamid.1", type: "text", text: { body: "hi" } }] } }] }] }), send = (sig: string) => open("webhooks/whatsapp", {}, { method: "POST", headers: { "x-hub-signature-256": sig }, body });
  const queued = async () => (await sql`select 1 from jobs where kind = 'wa_change'`).length; assert.equal((await send("sha256=wrong")).status, 401); assert.equal(await queued(), 0); assert.equal((await send(`sha256=${hmac("app", body)}`)).status, 200); assert.equal(await queued(), 1);
  const order = "{}", sig = createHmac("sha256", "shh").update(order).digest("base64"), shop = (s: string) => open("webhooks/shopify/[ws]", { ws: a.ws }, { method: "POST", headers: { "x-shopify-hmac-sha256": s, "x-shopify-topic": "other" }, body: order }); assert.equal((await shop("wrong")).status, 401); assert.equal((await shop(sig)).status, 200);
});
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const signIn = async (password: string) => { try { return (await login(null, form({ email: "rahul@alpha.example", password })))?.error; } catch (e) { if (e instanceof Gone) return e.to; throw e; } };
test("signing in: strangers can't lock out a browser that is known, and a known one still can't guess for ever", async () => {
  const flood = () => sql`insert into login_attempts (key) select 'all:rahul@alpha.example' from generate_series(1, 100)`; jar.clear(); head.set("x-forwarded-for", "9.9.9.9");
  assert.equal(await signIn(PW), "/dashboard"); const mark = jar.get("crm_known")!; assert.ok(mark && !mark.includes("rahul")); await flood();
  jar.clear(); assert.match((await signIn(PW))!, /Too many/, "a new browser waits"); jar.set("crm_known", "0".repeat(32)); assert.match((await signIn(PW))!, /Too many/, "a made-up mark is worth nothing");
  jar.clear(); jar.set("crm_known", mark); assert.equal(await signIn(PW), "/dashboard");
  jar.clear(); jar.set("crm_known", mark); for (let i = 0; i < 10; i++) { head.set("x-forwarded-for", `8.8.8.${i}`); assert.match((await signIn("wrong"))!, /incorrect/); } assert.match((await signIn(PW))!, /Too many/); head.delete("x-forwarded-for"); await sql`delete from login_attempts`;
});
test("addresses: one IPv6 customer counts once, however many they use", () => {
  assert.equal(network("2001:db8:1:2:aaaa::1"), network("2001:0db8:1:2:ffff:1:2:3")); assert.notEqual(network("2001:db8:1:2::1"), network("2001:db8:1:3::1")); assert.equal(network("2001:db8::1"), "2001:db8:0:0::/64"); assert.equal(network("::ffff:1.2.3.4"), "1.2.3.4"); assert.equal(network("1.2.3.4"), "1.2.3.4"); assert.equal(network(""), "");
});
test("a made-up password link is refused before any slow work", async () => {
  const start = Date.now(); for (let i = 0; i < 40; i++) assert.match((await choosePassword(null, form({ token: `x${i}`, password: "long enough password" })))!.error!, /expired/); assert.ok(Date.now() - start < 1500, `${Date.now() - start} ms for 40`);
});
test("moving to another number never takes a colleague's chat", async () => {
  await sql`update workspaces set visibility = 'own' where id = ${a.ws}`; const n = await one(sql`insert into numbers (workspace_id, team_id, label) values (${a.ws}, ${a.team}, 'Second') returning id`);
  const hidden = await one(sql`insert into conversations (workspace_id, contact_id, number_id, team_id, owner_id, assignee_id) values (${a.ws}, ${a.contact}, ${n.id}, ${a.team}, ${a.rahul}, ${a.rahul}) returning id`), holder = async () => (await one(sql`select owner_id from conversations where id = ${hidden.id}`)).owner_id;
  await as(a.priya, a.ws); assert.match((await switchNumber(a.chat))!.error!, /works again/); await sql`update numbers set health = 'down' where id = ${a.line}`; assert.match((await switchNumber(a.chat))!.error!, /no other working number/); assert.equal(await holder(), a.rahul);
  await as(a.boss, a.ws); assert.equal((await switchNumber(a.chat))!.data, hidden.id, "an admin sees both, so may join them"); await sql`update numbers set health = 'ok'`; await sql`update workspaces set visibility = 'all' where id = ${a.ws}`;
});
test("pages only run the app's own scripts", () => {
  const go = () => proxy(new NextRequest("http://localhost:3200/login")).headers.get("content-security-policy")!, p = go(); assert.match(p, /script-src 'self' 'nonce-[\w+/=]{20,}' 'strict-dynamic';/); assert.ok(!/script-src[^;]*unsafe/.test(p)); assert.match(p, /frame-ancestors 'none'/); assert.notEqual(p, go(), "a new code each time");
});
/** Calls an address the way the phone app does: a token in a header, no cookies. */
async function phone(path: string, token: string | null, o: { params?: Record<string, string>; method?: string; body?: unknown; form?: FormData; query?: string; signal?: AbortSignal } = {}) {
  jar.clear(); if (token) head.set("authorization", `Bearer ${token}`); else head.delete("authorization");
  try {
    return await open(path, o.params ?? {}, { method: o.method ?? (o.body !== undefined || o.form ? "POST" : "GET"), headers: { ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(o.form ? { body: o.form } : o.body !== undefined ? { body: JSON.stringify(o.body) } : {}), query: o.query, ...(o.signal ? { signal: o.signal } : {}) });
  } finally { if (path !== "events") head.delete("authorization"); }
}
const enter = async (email: string) => (await (await phone("app/login", null, { body: { email, password: PW, device: "Test phone" } })).json()) as { token: string; known: string };
const APP: [string, string, Record<string, string>?][] = [["app/me", "GET"], ["app/chats", "GET"], ["app/chats/[id]", "GET", { id: "chat" }], ["app/chats/[id]/reply", "POST", { id: "chat" }], ["app/chats/[id]/[act]", "POST", { id: "chat", act: "close" }], ["app/next", "GET"], ["app/available", "POST"], ["app/brands", "POST"], ["app/devices", "POST"], ["app/devices", "DELETE"], ["app/devices/test", "POST"], ["app/logout", "POST"], ["app/today", "GET"], ["app/contacts", "GET"], ["app/contacts", "POST"], ["app/contacts/[id]", "POST", { id: "chat" }], ["app/contacts/[id]/chat", "POST", { id: "chat" }], ["app/deals/[id]/[act]", "POST", { id: "chat", act: "move" }], ["app/bookings/[id]/[act]", "POST", { id: "chat", act: "done" }], ["app/notes/[id]", "POST", { id: "chat" }]];

test("the phone app: nothing without its own token, and a browser cookie doesn't count", async () => {
  for (const [path, method, params] of APP) {
    const p = Object.fromEntries(Object.entries(params ?? {}).map(([k, v]) => [k, v === "chat" ? a.chat : v]));
    for (const t of [null, "x".repeat(43)]) assert.equal((await phone(path, t, { method, params: p })).status, 401, `${path} with ${t}`);
    await as(a.priya, a.ws); assert.equal((await open(path, p, { method })).status, 401, `${path} with a cookie`);
  }
  const brand = await (await phone("app/brand", null)).json(); assert.deepEqual(Object.keys(brand), ["name", "color", "logo"]);
});
test("the phone app: signing in, wrong passwords, codes and signing out", async () => {
  await sql`delete from login_attempts`; const wrong = await phone("app/login", null, { body: { email: "priya@alpha.example", password: "nope" } }); assert.equal(wrong.status, 422); assert.match((await wrong.json()).error, /incorrect/);
  assert.equal((await phone("app/login", null, { body: { email: 5 } })).status, 400); assert.equal((await phone("app/login", null, { body: { email: "x", password: "y".repeat(300_000) } })).status, 422);
  const s = await enter(" Priya@Alpha.example "); assert.ok(s.token.length > 30); const me = await (await phone("app/me", s.token)).json(); assert.equal(me.user.name, "priya alpha"); assert.equal(me.brand.name, "alpha"); assert.equal(me.admin, false); assert.equal(me.push, false); assert.ok(me.team.some((t: any) => t.id === a.rahul)); assert.ok(!JSON.stringify(me).match(/_enc|verify_token|password/));
  // Strangers guessing can't lock out a phone that signed in before.
  await sql`insert into login_attempts (key) select 'all:priya@alpha.example' from generate_series(1, 100)`; assert.match((await (await phone("app/login", null, { body: { email: "priya@alpha.example", password: PW } })).json()).error, /Too many/);
  assert.ok((await (await phone("app/login", null, { body: { email: "priya@alpha.example", password: PW, known: s.known } })).json()).token); await sql`delete from login_attempts`;
  // With sign-in codes the password alone gives no token.
  const { secret } = await beginCodes(a.rahul), key = await one(sql`select totp_enc from users where id = ${a.rahul}`); assert.ok(secret.length === 32 && base32(Buffer.from("a")).length); const bytes = Buffer.from((await import("../src/lib/crypto")).decrypt(key.totp_enc), "hex");
  const spare = await confirmCodes(a.rahul, codeAt(bytes, stepNow())), half = (await enter("rahul@alpha.example")) as any; assert.equal(half.token, undefined); assert.ok(half.step); assert.ok(!half.step.includes(a.rahul));
  assert.match((await (await phone("app/login/code", null, { body: { step: half.step, code: "abcde-abcde" } })).json()).error, /isn't right/); assert.equal((await phone("app/login/code", null, { body: { step: "made up", code: spare[0] } })).status, 401);
  assert.ok((await (await phone("app/login/code", null, { body: { step: half.step, code: spare[0] } })).json()).token); await sql`update users set totp_at = null, totp_enc = null, spare_codes = '{}' where id = ${a.rahul}`;
  // Using the app keeps it signed in. Signing out ends it at once.
  await sql`update sessions set expires_at = now() + interval '2 days' where token_hash = ${sha256(s.token)}`; await phone("app/me", s.token); assert.ok((await one(sql`select expires_at > now() + interval '29 days' as long from sessions where token_hash = ${sha256(s.token)}`)).long);
  assert.equal((await phone("app/logout", s.token, { method: "POST" })).status, 200); assert.equal((await phone("app/me", s.token)).status, 401);
});
test("the phone app: the inbox, one chat, and never another brand's or a hidden one", async () => {
  const mine = await enter("priya@alpha.example"), theirs = await enter("boss@beta.example"), rahul = await enter("rahul@alpha.example"), chat = { id: a.chat };
  const list = await (await phone("app/chats", mine.token)).json(); assert.ok(list.chats.some((c: any) => c.id === a.chat)); assert.ok(!JSON.stringify(await (await phone("app/chats", theirs.token)).json()).includes(a.chat)); assert.equal((await (await phone("app/chats", mine.token, { query: "?q=secret" })).json()).chats.length, 1);
  const one1 = await (await phone("app/chats/[id]", mine.token, { params: chat })).json(); assert.equal(one1.contact.name, "Customer of alpha"); assert.equal(one1.chat.can_type, true); assert.ok(one1.messages.some((m: any) => m.body === "secret words" && m.file)); assert.ok(!/media_file|wa_message_id|wa_user_id/.test(JSON.stringify(one1)));
  assert.equal((await phone("app/chats/[id]", theirs.token, { params: chat })).status, 404); assert.equal((await phone("app/chats/[id]", mine.token, { params: { id: "../me" } })).status, 404);
  for (const act of ["read", "close", "reopen", "no-reply", "needs-reply", "handover", "template", "ai", "call", "reason", "other-number", "catch-up"]) { const r = await phone("app/chats/[id]/[act]", theirs.token, { params: { ...chat, act }, body: { to: `user:${b.priya}`, result: "talked", on: true } }); assert.notEqual(r.status, 200, act); }
  await sql`update workspaces set visibility = 'own', mask_numbers = true where id = ${a.ws}`; assert.equal((await phone("app/chats/[id]", rahul.token, { params: chat })).status, 404, "a colleague's private chat"); assert.ok(!(await (await phone("app/chats", rahul.token)).text()).includes(a.chat));
  assert.match((await (await phone("app/chats/[id]", mine.token, { params: chat })).json()).contact.phone, /•/, "hidden numbers stay hidden"); await sql`update workspaces set visibility = 'all', mask_numbers = false where id = ${a.ws}`;
  assert.equal((await phone("app/brands", mine.token, { body: { id: b.ws } })).status, 404); assert.equal((await phone("app/brands", mine.token, { body: { id: a.ws } })).status, 200);
  assert.equal((await open("media/[id]", { id: a.photo })).status, 401); head.set("authorization", `Bearer ${mine.token}`); assert.equal((await open("media/[id]", { id: a.photo })).status, 200, "photos open with the same token"); head.delete("authorization");
});
test("the phone app: replying, files, notes, hand-over and the buttons", async () => {
  const { token } = await enter("priya@alpha.example"), chat = { id: a.chat }, send = (o: Record<string, string | File>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return phone("app/chats/[id]/reply", token, { params: chat, form: f }); };
  await sql`update conversations set last_inbound_at = now(), status = 'open', waiting_since = now(), target_at = now() + interval '5 minutes', needs_human = true where id = ${a.chat}`;
  const count = async (body: string) => (await sql`select 1 from messages where conversation_id = ${a.chat} and body = ${body}`).length;
  assert.equal((await send({ body: "From my phone", key: "k1", conversation: b.chat })).status, 200, "the address decides the chat, not the form"); assert.equal((await (await send({ body: "From my phone", key: "k1" })).json()).ok, "That was already sent"); assert.equal(await count("From my phone"), 1);
  assert.equal((await send({ body: "", key: "k2", file: new File([new Uint8Array(9)], "photo.jpg", { type: "image/jpeg" }) })).status, 200); assert.equal((await one(sql`select kind from messages where media_name = 'photo.jpg'`)).kind, "image");
  assert.equal((await send({ body: "Only for us", note: "1" })).status, 200); assert.equal((await one(sql`select direction from messages where body = 'Only for us'`)).direction, "note");
  assert.equal((await phone("app/chats/[id]/reply", token, { params: chat, body: { body: "x" } })).status, 415); assert.equal((await send({ body: "big", file: new File([new Uint8Array(17 * 1024 * 1024 + 10)], "a.pdf") })).status, 413);
  await sql`update conversations set last_inbound_at = now() - interval '25 hours' where id = ${a.chat}`; assert.equal((await send({ body: "Too late" })).status, 422, "WhatsApp's 24-hour rule holds here too"); assert.equal(await count("Too late"), 0); await sql`update conversations set last_inbound_at = now() where id = ${a.chat}`;
  const act = async (name: string, body: object = {}) => { const r = await phone("app/chats/[id]/[act]", token, { params: { ...chat, act: name }, body }); return { status: r.status, ...(await r.json()) }; }, now = () => one(sql`select status, assignee_id, ai_on from conversations where id = ${a.chat}`);
  assert.equal((await act("close")).status, 200); assert.equal((await now()).status, "closed"); assert.equal((await act("reopen")).status, 200); assert.equal((await act("ai", { on: true })).status, 200); assert.equal((await now()).ai_on, true);
  assert.equal((await act("handover", { to: `user:${a.rahul}`, note: "Knows Hindi", mode: "transfer" })).status, 200); assert.equal((await now()).assignee_id, a.rahul); assert.equal((await act("handover", { to: `user:${b.priya}` })).status, 422, "not to another brand's person");
  for (const bad of ["constructor", "toString", "delete"]) assert.equal((await act(bad)).status, 404); assert.equal((await phone("app/available", token, { body: { on: true } })).status, 200); assert.equal((await phone("app/next", token)).status, 200);
});
test("the phone app: today, customers, deals and visits, each only for people of this brand", async () => {
  const mine = await enter("priya@alpha.example"), theirs = await enter("boss@beta.example"), chat = { id: a.chat }, { contact_id: who } = await one(sql`select contact_id from conversations where id = ${a.chat}`);
  const go = async (path: string, params: Record<string, string>, body: object = {}, token = mine.token) => { const r = await phone(path, token, { params, body }); return { status: r.status, ...(await r.json()) }; };
  const today = () => phone("app/today", mine.token).then((r) => r.json()), day = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10), next = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  assert.equal((await go("app/chats/[id]/[act]", { ...chat, act: "remind" }, { on: next, note: "Send the offer" })).status, 200); assert.equal((await go("app/chats/[id]/[act]", { ...chat, act: "remind" }, { on: day, note: "Other" })).data.has.note, "Send the offer", "asks before replacing a date"); assert.equal((await go("app/chats/[id]/[act]", { ...chat, act: "remind" }, { on: "soon" })).status, 422);
  const deal = await one(sql`select id, stage_id from deals where contact_id = ${who} and follow_up_on is not null`); await sql`update deals set follow_up_on = current_date - 1, owner_id = ${a.priya} where id = ${deal.id}`; assert.ok((await today()).follow.some((f: any) => f.id === deal.id && f.late && f.contact === who));
  const at = new Date(Date.now() + 36e5).toISOString(), visit = { title: "Site visit", at, user: a.priya, key: "v1" }; assert.equal((await go("app/chats/[id]/[act]", { ...chat, act: "visit" }, visit)).ok.slice(0, 6), "Booked"); await go("app/chats/[id]/[act]", { ...chat, act: "visit" }, visit); const booked = await sql`select id from bookings where contact_id = ${who} and title = 'Site visit'`; assert.equal(booked.length, 1, "pressed twice, booked once");
  assert.equal((await go("app/chats/[id]/[act]", { ...chat, act: "visit" }, { ...visit, user: b.priya, key: "v2" })).status, 422, "nobody from another brand"); assert.equal((await go("app/bookings/[id]/[act]", { id: booked[0].id, act: "done" }, {}, theirs.token)).status, 422); assert.equal((await go("app/bookings/[id]/[act]", { id: booked[0].id, act: "done" })).status, 200);
  const stages = (await (await phone("app/me", mine.token)).json()).brand.stages, won = stages.find((s: any) => s.kind === "won").id, lost = stages.find((s: any) => s.kind === "lost").id;
  assert.equal((await go("app/deals/[id]/[act]", { id: deal.id, act: "move" }, { stage: deal.stage_id }, theirs.token)).status, 422); assert.equal((await go("app/deals/[id]/[act]", { id: deal.id, act: "move" }, { stage: won })).status, 422, "a win needs a value"); assert.equal((await go("app/deals/[id]/[act]", { id: deal.id, act: "close" }, { stage: lost })).status, 422, "a loss needs a reason");
  assert.equal((await go("app/deals/[id]/[act]", { id: deal.id, act: "followed-up" })).status, 200); assert.equal((await go("app/deals/[id]/[act]", { id: deal.id, act: "close" }, { stage: won, value: 500 })).ok, "Deal won"); for (const p of ["app/deals/[id]/[act]", "app/bookings/[id]/[act]"]) assert.equal((await go(p, { id: deal.id, act: "constructor" })).status, 404);
  const list = await (await phone("app/contacts", mine.token, { query: "?q=Customer" })).json(); assert.ok(list.contacts.some((c: any) => c.id === who)); assert.ok(!(await (await phone("app/contacts", theirs.token)).text()).includes(who));
  const c = await one(sql`select name, coalesce(email, '') as email, coalesce(company, '') as company, notes, array_to_string(tags, ', ') as tags, opt_in, wa_id from contacts where id = ${who}`), { wa_id, ...was } = c;
  await sql`update contacts set notes = 'From a colleague' where id = ${who}`; assert.equal((await go("app/contacts/[id]", { id: who }, { ...was, company: "Acme", was })).status, 200); const saved = await one(sql`select company, notes, wa_id from contacts where id = ${who}`); assert.deepEqual({ ...saved }, { company: "Acme", notes: "From a colleague", wa_id }, "only what changed is saved");
  assert.equal((await go("app/contacts/[id]", { id: who }, { ...was, was }, theirs.token)).status, 422); assert.equal((await go("app/contacts/[id]", { id: who }, { name: "x" })).status, 400);
  assert.equal((await go("app/contacts/[id]/chat", { id: who })).data, a.chat); assert.equal((await go("app/contacts/[id]/chat", { id: who }, {}, theirs.token)).status, 422);
  assert.equal((await go("app/contacts", {}, { name: "New one", phone: "+91 98765 00001" })).ok, "Contact added"); assert.equal((await go("app/contacts", {}, { name: "No number" })).status, 422);
  await sql`insert into coaching_notes (workspace_id, user_id, author_id, body) values (${a.ws}, ${a.priya}, ${a.rahul}, 'Well done')`; const [note] = (await today()).notes; assert.equal(note.body, "Well done"); await go("app/notes/[id]", { id: note.id }, {}, theirs.token); assert.equal((await today()).notes.length, 1); await go("app/notes/[id]", { id: note.id }); assert.equal((await today()).notes.length, 0);
});
test("the phone app: live updates use the same token, and stop when the sign-in ends", async () => {
  const s = await enter("priya@alpha.example"), stop = new AbortController(), r = await phone("events", s.token, { signal: stop.signal }); assert.equal(r.status, 200); const from = r.body!.getReader(), read = async () => new TextDecoder().decode((await from.read()).value); assert.match(await read(), /beat/);
  await sql.notify("crm", JSON.stringify({ w: a.ws, c: a.chat, u: [a.priya], m: "Riya is waiting for you" })); const heard = await read(); assert.match(heard, new RegExp(a.chat)); assert.match(heard, /waiting for you/); stop.abort(); head.delete("authorization");
});
test("the phone app: alerts go to the phone that is signed in, and to no other", async () => {
  const s = await enter("priya@alpha.example"), addr = `phone-address-${"x".repeat(40)}`, left = async () => (await sql`select 1 from push_devices where kind = 'app'`).length;
  assert.equal((await phone("app/devices", s.token, { body: { token: "http://evil.example/?a" } })).status, 400); assert.equal((await phone("app/devices", s.token, { body: { token: addr, label: "Pixel" } })).status, 200); assert.equal((await phone("app/devices", s.token, { body: { token: `${addr}2`, label: "Pixel" } })).status, 200); assert.equal(await left(), 1, "one address for each phone");
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 }), key = { project_id: "my-crm", client_email: "x@my-crm.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) };
  for (const bad of ["nonsense", JSON.stringify({ ...key, project_id: "../x" }), JSON.stringify({ ...key, client_email: "me@evil.example" })]) assert.throws(() => fcmAccount(bad)); assert.equal(fcmAccount(""), null);
  process.env.FCM_SERVICE_ACCOUNT = Buffer.from(JSON.stringify(key)).toString("base64");
  const calls: { url: string; body: any }[] = []; let answer = 200;
  const google = (async (url: string, o: any) => { if (url.includes("oauth2")) { const [h, p, sig] = o.body.get("assertion").split("."); assert.ok(createVerify("RSA-SHA256").update(`${h}.${p}`).verify(publicKey, sig, "base64url")); return Response.json({ access_token: "pass", expires_in: 3600 }); } assert.equal(o.headers.authorization, "Bearer pass"); calls.push({ url, body: JSON.parse(o.body) }); return answer === 200 ? Response.json({}) : Response.json({ error: { status: "UNREGISTERED" } }, { status: answer }); }) as typeof fetch;
  const alert = { workspaceId: a.ws, conversationId: a.chat, users: [a.priya], text: "Riya: my order is late" }, go = (p: any = alert) => pushAlert(p, async () => {}, (t, m) => sendApp(t, m, google));
  assert.equal(await go(), 1); const m = calls[0].body.message; assert.match(calls[0].url, /projects\/my-crm\/messages:send$/); assert.equal(m.token, `${addr}2`); assert.deepEqual(m.data, { ws: a.ws, chat: a.chat }); assert.equal(m.notification.body, "A customer needs you", "the customer's words stay private unless the brand allows them"); assert.equal(m.android.priority, "HIGH"); assert.equal(m.apns.headers["apns-priority"], "10");
  assert.equal(await go({ ...alert, users: [a.rahul] }), 0); assert.equal(await go({ ...alert, workspaceId: b.ws }), 0, "not for a brand they aren't in");
  await sql`update sessions set expires_at = now() - interval '1 minute' where token_hash = ${sha256(s.token)}`; assert.equal(await go(), 0, "nothing after the sign-in ran out"); await sql`update sessions set expires_at = now() + interval '1 day' where token_hash = ${sha256(s.token)}`;
  answer = 404; assert.equal(await go(), 0); assert.equal(await left(), 0, "an app that was removed is forgotten"); delete process.env.FCM_SERVICE_ACCOUNT;
  await phone("app/devices", s.token, { body: { token: addr } }); assert.equal((await phone("app/devices/test", s.token, { method: "POST" })).status, 422, "says so when Firebase isn't set up"); assert.equal((await phone("app/devices", s.token, { method: "DELETE" })).status, 200); assert.equal(await left(), 0);
  await phone("app/devices", s.token, { body: { token: addr } }); assert.equal(await left(), 1); await phone("app/logout", s.token, { method: "POST" }); assert.equal(await left(), 0, "signing out stops the alerts");
});
test("no address was left out", async () => {
  const all = (await readdir("src/app/api", { recursive: true })).filter((f) => /route\.tsx?$/.test(f)).map((f) => f.replace(/\/route\.tsx?$/, "")); assert.deepEqual(all.filter((f) => !used.has(f)), ["icon/[id]/[size]"].filter((f) => all.includes(f)));
});
