/** Opens every address outside the pages: signed out, as an agent, as another brand's owner, and as someone who may. Then the ways a stranger could misuse them. */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { NextRequest } from "next/server";
import { choosePassword, login } from "../src/app/actions/auth";
import { switchNumber } from "../src/app/actions/desk";
import { sendReply } from "../src/app/actions/inbox";
import { encrypt, hashPassword, hmac, sha256 } from "../src/lib/crypto";
import { sql } from "../src/lib/db";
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
test("no address was left out", async () => {
  const all = (await readdir("src/app/api", { recursive: true })).filter((f) => /route\.tsx?$/.test(f)).map((f) => f.replace(/\/route\.tsx?$/, "")); assert.deepEqual(all.filter((f) => !used.has(f)), ["icon/[id]/[size]"].filter((f) => all.includes(f)));
});
