import { daytime, plan } from "../src/lib/bookings";
import { shopPhone } from "../src/lib/shopify";
import { readReferral } from "../src/lib/sources";
import assert from "node:assert/strict";
import { test } from "node:test";
import { keywordHit } from "../src/lib/automations";
import { matchFaq, transcript } from "../src/lib/ai";
import { decrypt, encrypt, hashPassword, verifyPassword } from "../src/lib/crypto";
import { readMessage } from "../src/lib/inbound";
import { isPrivate } from "../src/lib/outgoing-webhooks";
import { sniffImage } from "../src/lib/storage";
import { isPushService } from "../src/lib/push";
import { isHolding, nextMorning, countVars, csvCell, fillVars, normalizePhone, contrast, fillColor, onColor, parseCsv, windowOpen, withinHours } from "../src/lib/util";
process.env.APP_KEY = "ab".repeat(32);

test("phone numbers", () => { assert.equal(normalizePhone("+91 98765-43210"), "919876543210"); assert.equal(normalizePhone("0091 9876543210"), "919876543210"); assert.equal(normalizePhone("123"), null); });
test("csv: quotes, newlines, BOM, CRLF", () => assert.deepEqual(parseCsv('\uFEFFname,phone\r\n"Rao, ""R""",91\r\n"a\nb",2\n\n'), [["name", "phone"], ['Rao, "R"', "91"], ["a\nb", "2"]]));
test("csv export defuses formulas", () => { assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)"); assert.equal(csvCell('a"b,c'), '"a""b,c"'); });
test("template variables", () => { assert.equal(countVars("Hi {{1}} {{2}} {{1}}"), 2); assert.equal(fillVars("Hi {{1}}", ["$& Riya"]), "Hi $& Riya"); });
test("24-hour window", () => { const n = Date.now(); assert.ok(windowOpen(new Date(n - 23.9 * 36e5), n)); assert.ok(!windowOpen(new Date(n - 24 * 36e5), n)); assert.ok(!windowOpen(null)); });
test("business hours follow the brand's time zone", () => {
  const ws = { timezone: "Asia/Kolkata", hours_start: 9, hours_end: 19, work_days: [1, 2, 3, 4, 5, 6] };
  assert.ok(withinHours(ws, new Date("2026-12-28T04:00:00Z"))); // Mon 09:30 IST
  assert.ok(!withinHours(ws, new Date("2026-12-28T14:00:00Z"))); // Mon 19:30 IST
  assert.ok(!withinHours(ws, new Date("2026-12-27T05:00:00Z"))); // Sunday
});
test("keywords match whole words, in any script", () => { assert.ok(!keywordHit("this is it", ["hi"])); assert.ok(keywordHit("Hi!", ["hi"])); assert.ok(keywordHit("कीमत क्या है?", ["कीमत"])); assert.ok(keywordHit("I want to talk to us.", ["talk to us"])); });
test("basic FAQ mode only answers close matches", () => {
  const f = [{ question: "Do you deliver on weekends?", answer: "Yes" }, { question: "Which payment methods do you accept?", answer: "UPI" }];
  assert.equal(matchFaq("do you deliver on weekends", f)?.answer, "Yes"); assert.equal(matchFaq("Weekend pe delivery hai?", f)?.answer, "Yes"); assert.equal(matchFaq("my parcel is broken", f), null); assert.equal(matchFaq("?", f), null);
});
test("transcript merges turns and starts with the customer", () => assert.deepEqual(
  transcript([{ direction: "out", body: "promo", kind: "text" }, { direction: "in", body: "hi", kind: "text" }, { direction: "in", body: "", kind: "image" }, { direction: "out", body: "yo", kind: "text" }] as any),
  [{ role: "user", content: "hi\n[image attachment]" }, { role: "assistant", content: "yo" }]));
test("encryption round-trips and rejects tampering", () => { const e = encrypt("tok"); assert.equal(decrypt(e), "tok"); const b = Buffer.from(e, "base64"); b[b.length - 1] ^= 1; assert.throws(() => decrypt(b.toString("base64"))); });
test("passwords", async () => { const h = await hashPassword("correct horse"); assert.ok(await verifyPassword("correct horse", h)); assert.ok(!(await verifyPassword("wrong", h))); });
test("private addresses are blocked for webhooks", () => { for (const ip of ["127.0.0.1", "10.1.2.3", "172.18.0.2", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1", "168.63.129.16", "64:ff9b:1::a00:1", "2002:a00:1::", "::a00:1"]) assert.ok(isPrivate(ip), ip); assert.ok(!isPrivate("8.8.8.8")); assert.ok(!isPrivate("2606:4700::1111")); });
test("logos are checked by content", () => { assert.equal(sniffImage(Buffer.from("<svg onload=alert(1)>")), null); assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0])), "image/jpeg"); });
test("text on brand colours stays readable", () => { assert.equal(onColor("#d9480f"), "#ffffff"); assert.equal(onColor("#ffe066"), "#221510");
  const h = (n: number) => n.toString(16).padStart(2, "0"); for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) { const c = `#${h(r)}${h(g)}${h(b)}`; assert.ok(contrast(fillColor(c), onColor(c)) >= 4.5, c); }
  assert.equal(fillColor("#0b7a5b"), "#0b7a5b", "a readable colour is left alone"); });
test("Meta message types", () => { assert.equal(readMessage({ type: "interactive", interactive: { button_reply: { title: "Buy" } } }).body, "Buy"); assert.equal(readMessage({ type: "button", button: { text: "Yes" } }).body, "Yes"); assert.equal(readMessage({ type: "poll" }).kind, "unsupported"); });

test("Claude request: grounded prompt, structured reply, and handoff on refusal or bad key", async () => {
  const { createServer } = await import("node:http");
  let seen: any, headers: any, res: [number, object];
  const s = createServer((q, r) => { let b = ""; q.on("data", (c) => (b += c)); q.on("end", () => { seen = JSON.parse(b); headers = q.headers; r.writeHead(res[0], { "content-type": "application/json" }); r.end(JSON.stringify(res[1])); }); });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(s.address() as any).port}`;
  const { decide } = await import("../src/lib/ai");
  const ws = { brand_name: "Acme", ai_instructions: "Be brief", ai_key_enc: encrypt("sk-ant-test"), timezone: "Asia/Kolkata", hours_start: 9, hours_end: 19, work_days: [1, 2, 3, 4, 5] } as any;
  const ask = () => decide(ws, [{ question: "Deliver on weekends?", answer: "Yes" }], [{ direction: "in", body: "Weekend pe delivery hai?", kind: "text" }]);
  const msg = (stop: string, text: string) => ({ id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", stop_reason: stop, stop_sequence: null, content: text ? [{ type: "text", text }] : [], usage: { input_tokens: 5, cache_read_input_tokens: 10, output_tokens: 7 } });
  try {
    res = [200, msg("end_turn", JSON.stringify({ action: "reply", reply: "Haan!", topic: "", reason: "FAQ" }))];
    const r = await ask();
    assert.deepEqual([r.action, r.reply, r.input, r.output], ["reply", "Haan!", 15, 7]);
    assert.equal(headers["x-api-key"] ?? headers.authorization, "Bearer sk-ant-test"); assert.equal(seen.model, "claude-opus-5-6"); assert.equal(seen.fallbacks, "default"); assert.equal(seen.output_config.format.type, "json_schema");
    assert.match(seen.system[0].text, /Deliver on weekends\?/); assert.deepEqual(seen.messages, [{ role: "user", content: "Weekend pe delivery hai?" }]);
    res = [200, msg("refusal", "")]; assert.equal((await ask()).action, "handoff");
    res = [401, { type: "error", error: { type: "authentication_error", message: "bad" } }]; await assert.rejects(ask());
  } finally { s.close(); delete process.env.ANTHROPIC_BASE_URL; }
});

test("reply targets count only open hours, across nights, weekends and time zones", async () => {
  const { addWorkingMins, workingSecs } = await import("../src/lib/util");
  const h = { timezone: "Asia/Kolkata", hours_start: 9, hours_end: 19, work_days: [1, 2, 3, 4, 5, 6] }, at = (s: string) => new Date(`${s}+05:30`);
  const eq = (a: Date, b: string) => assert.equal(a.toISOString(), at(b).toISOString());
  eq(addWorkingMins(h, at("2026-12-23T10:07:00"), 30), "2026-12-23T10:37:00");
  eq(addWorkingMins(h, at("2026-12-23T18:50:00"), 30), "2026-12-24T09:20:00");
  eq(addWorkingMins(h, at("2026-12-26T23:00:00"), 10), "2026-12-28T09:10:00"); // Saturday night to Monday.
  eq(addWorkingMins(h, at("2026-12-26T23:00:00"), 10, true), "2026-12-26T23:10:00");
  assert.equal(workingSecs(h, at("2026-12-26T18:50:00"), at("2026-12-28T09:05:00")), 900);
  assert.equal(workingSecs(h, at("2026-12-23T10:00:00"), at("2026-12-23T10:00:42")), 42);
});

test("holding replies are told apart from answers", () => {
  for (const t of ["Hi", "hello sir", "one moment", "Hi ma'am, checking", "1 min", "Just a sec!", "will get back to you", "ek minute", "Rukiye", "एक मिनट", "pls wait", "Good morning"]) assert.ok(isHolding(t), t);
  for (const t of ["Yes", "₹499", "It's in stock", "Hi! Which size do you need?", "We are open 9 to 7", "Your order is on the way", "", "Sure, I have booked your appointment for Monday and you will get a reminder, one moment"]) assert.ok(!isHolding(t), t);
});
test("tomorrow morning means the next working day, half an hour after opening", () => {
  const ws = { timezone: "Asia/Kolkata", hours_start: 9, hours_end: 19, work_days: [1, 2, 3, 4, 5, 6] };
  assert.equal(nextMorning(ws, new Date("2026-12-26T13:00:00Z")).toISOString(), "2026-12-28T04:00:00.000Z"); // Saturday evening to Monday 09:30.
  assert.equal(nextMorning({ ...ws, timezone: "UTC" }, new Date("2026-12-23T07:00:00Z")).toISOString(), "2026-12-24T09:30:00.000Z");
});
test("alerts only go to real browser push services", () => {
  for (const u of ["https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-pn1p.notify.windows.com/w/?token=x"]) assert.ok(isPushService(u), u);
  for (const u of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.com/x", "https://127.0.0.1/x", "https://fcm.googleapis.com:8443/x", "https://evilpush.apple.com.co/x", "https://a@web.push.apple.com/x", "x"]) assert.ok(!isPushService(u), u);
});

test("booking messages go out in the daytime, and visits soon are asked at once", () => {
  const tz = "Asia/Kolkata", now = new Date("2026-12-26T06:30:00Z"); // Saturday noon in India.
  const p = plan(tz, "visit", new Date("2026-12-29T10:30:00Z"), now); assert.equal(p.ask.toISOString(), "2026-12-28T10:30:00.000Z"); assert.equal(p.remind!.toISOString(), "2026-12-29T08:30:00.000Z");
  assert.equal(plan(tz, "visit", new Date("2026-12-29T02:30:00Z"), now).ask.toISOString(), "2026-12-27T14:15:00.000Z", "an 8:00 visit is asked at 19:45 two evenings before, not at 8:00 at night-quiet time");
  assert.equal(+plan(tz, "visit", new Date("2026-12-27T05:30:00Z"), now).ask, +now); assert.equal(plan(tz, "visit", new Date("2026-12-27T05:30:00Z"), new Date("2026-12-26T17:00:00Z")).close, true); assert.equal(plan(tz, "visit", new Date("2026-12-26T08:00:00Z"), now).remind, null);
  assert.equal(plan(tz, "order", null, new Date("2026-12-26T18:00:00Z")).ask.toISOString(), "2026-12-27T03:30:00.000Z"); assert.equal(+daytime(tz, now, 1), +now);
});
test("shop phone numbers get a country code only when it's certain", () => {
  for (const [raw, c, out] of [["98765 43210", "IN", "919876543210"], ["09876543210", "IN", "919876543210"], ["+91 98765 43210", "IN", "919876543210"], ["919876543210", "IN", "919876543210"], ["+14155550123", "IN", "14155550123"], ["(415) 555-0123", "US", "14155550123"], ["9876543210", "ZZ", null], ["12", "IN", null], ["", "IN", null]] as const) assert.equal(shopPhone(raw, c), out, raw);
});
test("ad details are read from the first message, and odd ones don't break it", () => {
  assert.equal(readReferral({ referral: { source_type: "ad", source_id: "12", headline: "Diwali Kurta", ctwa_clid: "x" } })!.label, "Ad: Diwali Kurta"); assert.equal(readReferral({ referral: { source_type: "post", source_id: "9" } })!.label, "Post: 9");
  assert.equal(readReferral({}), null); assert.equal(readReferral({ referral: "x" }), null); assert.equal(readReferral({ referral: { headline: 5 } })!.label, "Post: unnamed");
});

test("numbers typed without a country code get the business's own", () => {
  for (const [typed, code, want] of [["98765 43210", "91", "919876543210"], ["098765 43210", "91", "919876543210"], ["919876543210", "91", "919876543210"], ["+65 9123 4567", "91", "6591234567"], ["9123 4567", "65", "6591234567"], ["98765 43210", "", "9876543210"], ["+1 415 555 0100", "91", "14155550100"]]) assert.equal(normalizePhone(typed, code), want, typed);
});

test("hours past midnight belong to the day they started", () => {
  const h = { timezone: "Asia/Kolkata", hours_start: 11, hours_end: 1, work_days: [1, 2, 3, 4, 5, 6] }, at = (s: string) => new Date(`${s}+05:30`);
  assert.ok(withinHours(h, at("2026-12-28T23:30:00"))); assert.ok(withinHours(h, at("2026-12-29T00:30:00"))); assert.ok(!withinHours(h, at("2026-12-29T01:00:00"))); assert.ok(withinHours(h, at("2026-12-27T00:30:00")), "Saturday night runs into Sunday"); assert.ok(!withinHours(h, at("2026-12-28T00:30:00")), "Sunday is closed, so Monday 00:30 is too");
  assert.equal(+nextMorning(h, at("2026-12-28T22:00:00")), +at("2026-12-29T11:30:00"), "morning is never half past midnight");
  assert.equal(+nextMorning({ ...h, hours_start: 0, hours_end: 24 }, at("2026-12-29T00:30:00")), +at("2026-12-29T06:30:00"), "after midnight, the morning is the one coming");
});

test("basic mode never answers a complaint with a saved answer", () => {
  const f = [{ question: "Do you deliver on weekends?", answer: "Yes" }];
  for (const q of ["Your weekend delivery never came, I want my money back", "weekend delivery didn't come", "weekend delivery nahi aaya", "is my weekend delivery late"]) assert.equal(matchFaq(q, f), null, q);
  assert.equal(matchFaq("Hi, do you deliver on weekends please", f)?.answer, "Yes"); assert.equal(matchFaq("can I cancel my order", [{ question: "How do I cancel my order?", answer: "Reply CANCEL" }])?.answer, "Reply CANCEL");
});

test("a phone number a spreadsheet shortened is refused, not turned into someone else's", () => {
  for (const x of ["9.19877E+11", "9.19877e11", "9,19877E+11"]) assert.equal(normalizePhone(x, "91"), null, x);
  assert.equal(normalizePhone("919876543210.0", "91"), "919876543210"); assert.equal(normalizePhone("98765 43210", "91"), "919876543210");
});
test("a worker stuck in a loop is ended, a busy one that still moves is not", async () => {
  const { spawnSync } = await import("node:child_process"), { mkdtempSync, writeFileSync } = await import("node:fs"), { tmpdir } = await import("node:os"), dir = mkdtempSync(`${tmpdir()}/watchdog-`);
  // From a file, as the real worker is started: Node passes "-e" and its options on to the watching thread.
  const run = (body: string) => { writeFileSync(`${dir}/run.mts`, `import { watchdog } from ${JSON.stringify(new URL("../src/worker/watchdog.ts", import.meta.url).href)}; watchdog(200); ${body}`); return spawnSync(process.execPath, ["--import", "tsx", `${dir}/run.mts`], { timeout: 15_000 }); };
  const stuck = run("setTimeout(() => { for (;;); }, 2000)"); assert.equal(stuck.signal, "SIGKILL"); assert.match(String(stuck.stderr), /stuck, restarting/);
  assert.equal(run("setTimeout(() => process.exit(0), 1500)").status, 0);
});
test("a recorded note becomes real Ogg Opus: every packet kept, in order, with the right length", async () => {
  const { webmToOgg } = await import("../src/lib/ogg");
  const el = (id: number[], b: number[]) => [...id, 0x40 | (b.length >> 8), b.length & 255, ...b], sound = Array.from({ length: 60 }, (_, i) => [0x78, ...Array(i === 7 ? 600 : 40).fill(i)]); // 0x78 = one 20 ms packet
  // As a browser writes it live: the segment and cluster don't know their length.
  const webm = Uint8Array.from([...el([0x1a, 0x45, 0xdf, 0xa3], [0]), 0x18, 0x53, 0x80, 0x67, 0x01, 255, 255, 255, 255, 255, 255, 255, ...el([0x16, 0x54, 0xae, 0x6b], el([0xae], el([0x63, 0xa2], [...Buffer.from("OpusHead"), 1, 1, 0, 0, 0x80, 0xbb, 0, 0, 0, 0, 0]))), 0x1f, 0x43, 0xb6, 0x75, 0x01, 255, 255, 255, 255, 255, 255, 255, ...sound.flatMap((p) => el([0xa3], [0x81, 0, 0, 0x80, ...p])), 0xa3, 0x44, 0]);
  const o = Buffer.from(webmToOgg(webm)), got: number[][] = [], flags: number[] = []; let at = 0, part: number[] = [], length = 0;
  while (at < o.length) { assert.equal(o.toString("latin1", at, at + 4), "OggS"); flags.push(o[at + 5]); length = o.readUInt32LE(at + 6); const n = o[at + 26]; let p = at + 27 + n; for (const l of o.subarray(at + 27, at + 27 + n)) { part.push(...o.subarray(p, p + l)); p += l; if (l < 255) { got.push(part); part = []; } } at = p; }
  assert.equal(Buffer.from(got[0]).toString("latin1", 0, 8), "OpusHead"); assert.equal(Buffer.from(got[1]).toString("latin1", 0, 8), "OpusTags"); assert.deepEqual(got.slice(2), sound, "a cut-off last packet is left out"); assert.equal(length, 60 * 960); assert.deepEqual([flags[0], flags.at(-1)], [2, 4]);
  assert.throws(() => webmToOgg(new Uint8Array(5)));
});
import { dealOn } from "../src/lib/import";
test("import: a currency written with a dot, such as Rs.45,000, is an amount", () => {
  const v = (raw: string) => dealOn({ get: (_: unknown, k: string) => (k === "value" ? raw : "") } as any, [], { stages: [{ id: "s", name: "New", kind: "open" }], today: "2026-12-27" } as any) as any;
  for (const x of ["Rs.45,000", "Rs. 45,000", "₹45,000", "45000"]) assert.equal(v(x).value, 45000, x);
  assert.match(v("1.200,50"), /isn't an amount/); assert.equal(v(".5").value, 0.5);
});

import { around } from "../src/lib/util";
test("the words around a template's blank", () => { assert.equal(around("Hi {{1}}, your order {{2}} is ready.\nReply here.", 1), "Hi …, your order …"); assert.equal(around("Hi {{1}}, your order {{2}} is ready.\nReply here.", 2), "…, your order … is ready. Reply"); assert.equal(around("{{1}}", 1), "…"); });

import { readView, spanOf, spanText, viewUrl } from "../src/lib/period";
test("dates for deals: weeks start on Monday, quarters and years turn over, odd input is ignored", () => {
  const at = (w: string, day: string, a = "", z = "") => { const s = spanOf(w, day, a, z); return s && `${s.from}/${s.to}`; };
  for (const [w, day, out] of [["today", "2026-12-27", "2026-12-27/2026-12-27"], ["week", "2026-12-27", "2026-12-21/2026-12-27"], ["week", "2026-12-28", "2026-12-28/2027-01-03"], ["last-week", "2027-01-01", "2026-12-21/2026-12-27"], ["month", "2028-02-10", "2028-02-01/2028-02-29"], ["last-month", "2027-01-31", "2026-12-01/2026-12-31"], ["last-month", "2026-03-31", "2026-02-01/2026-02-28"],
    ["quarter", "2026-12-27", "2026-10-01/2026-12-31"], ["last-quarter", "2027-02-15", "2026-10-01/2026-12-31"], ["year", "2026-12-27", "2026-01-01/2026-12-31"], ["last-year", "2026-12-27", "2025-01-01/2025-12-31"], ["", "2026-12-27", null], ["never", "2026-12-27", null]] as const) assert.equal(at(w, day), out, `${w} on ${day}`);
  assert.equal(at("custom", "2026-12-27", "2026-05-09", "2026-05-01"), "2026-05-01/2026-05-09", "the wrong way round is put right"); assert.equal(at("custom", "2026-12-27", "2026-05-01"), "2026-05-01/"); assert.equal(at("custom", "2026-12-27", "2026-02-31", "0000-01-01"), null); assert.equal(at("custom", "2026-12-27", "x' or 1=1"), null);
  assert.equal(spanText({ from: "2026-12-01", to: "2026-12-31" }), "1 Dec to 31 Dec 2026"); assert.equal(spanText({ from: "2026-12-28", to: "2027-01-03" }), "28 Dec 2026 to 3 Jan 2027"); assert.equal(spanText({ from: "", to: "2026-12-31" }), "up to 31 Dec 2026");
});
test("a view of the pipeline survives being written to its address and read again", () => {
  const back = (u: string) => { const { span: _, ...v } = readView(Object.fromEntries(new URL(u, "http://x").searchParams), "2026-12-27"); return v; };
  for (const u of ["/pipeline", "/pipeline?view=table&who=mine&when=last-quarter&by=closed", "/pipeline?view=table&when=month&by=due&sort=-value&page=3", "/pipeline?view=table&when=custom&from=2026-01-05&sort=title", "/pipeline?q=sofa&when=week"]) { const v = back(u), p = new URL(viewUrl(v, { page: v.page }), "http://x"); assert.deepEqual(back(p.href), v, u); }
  assert.equal(viewUrl(back("/pipeline?view=table&page=4"), { sort: "value", down: true }), "/pipeline?view=table&sort=-value", "a change starts on the first page"); assert.equal(viewUrl(back("/pipeline?when=__proto__&sort=constructor&by=toString&view=table&page=-2")), "/pipeline?view=table");
});

/** Stands in for every other provider. Each answers in its own format and checks what it was sent. */
async function withProvider(play: (path: string, body: any, headers: any, n: number) => [number, object], fn: (calls: any[]) => Promise<void>) {
  const { createServer } = await import("node:http"), calls: any[] = [];
  const s = createServer((q, r) => { let b = ""; q.on("data", (c) => (b += c)); q.on("end", () => { const body = b.startsWith("{") ? JSON.parse(b) : Object.fromEntries(new URLSearchParams(b)); calls.push({ path: q.url, body, headers: q.headers }); const [code, out] = play(q.url!, body, q.headers, calls.length); r.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(out)); }); });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r)); const at = `http://127.0.0.1:${(s.address() as any).port}`, env = { OPENAI_BASE_URL: `${at}/oa`, OPENROUTER_BASE_URL: `${at}/or`, GEMINI_BASE_URL: `${at}/gm`, VERTEX_BASE_URL: `${at}/vx`, GOOGLE_TOKEN_URL: `${at}/token` };
  Object.assign(process.env, env); try { await fn(calls); } finally { s.closeAllConnections(); s.close(); for (const k of Object.keys(env)) delete process.env[k]; }
}
const WIRE = {
  openai: { call: (n: string, a: object) => ({ status: "completed", output: [{ type: "reasoning", id: "rs", encrypted_content: "zz", summary: [] }, { type: "function_call", call_id: "c1", name: n, arguments: JSON.stringify(a) }], usage: { input_tokens: 10, output_tokens: 5 } }), say: (t: string) => ({ status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: t }] }], usage: { input_tokens: 10, output_tokens: 5 } }), tool: (b: any) => b.tools?.[0].name, back: (b: any) => { assert.deepEqual(b.input.slice(-3).map((x: any) => x.type), ["reasoning", "function_call", "function_call_output"]); assert.equal(b.input.at(-3).encrypted_content, "zz"); return b.input.at(-1).output; } },
  openrouter: { call: (n: string, a: object) => ({ choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, reasoning_details: [{ x: 1 }], tool_calls: [{ id: "c1", type: "function", function: { name: n, arguments: JSON.stringify(a) } }] } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), say: (t: string) => ({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: t } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), tool: (b: any) => b.tools?.[0].function.name, back: (b: any) => { assert.deepEqual(b.messages.at(-2).reasoning_details, [{ x: 1 }]); assert.equal(b.messages.at(-1).tool_call_id, "c1"); return b.messages.at(-1).content; } },
  google: { call: (n: string, a: object) => ({ candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ functionCall: { id: "c1", name: n, args: a }, thoughtSignature: "sig" }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3, thoughtsTokenCount: 2 } }), say: (t: string) => ({ candidates: [{ finishReason: "STOP", content: { role: "model", parts: [{ text: "hmm", thought: true }, { text: t }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3, thoughtsTokenCount: 2 } }), tool: (b: any) => b.tools?.[0].functionDeclarations[0].name, back: (b: any) => { assert.equal(b.contents.at(-2).parts[0].thoughtSignature, "sig"); const f = b.contents.at(-1).parts[0].functionResponse; assert.equal(f.id, "c1"); return JSON.stringify(f.response); } },
};
test("every provider: look-up, structured answer, tokens, and the brand's own key and model", async () => {
  const { think, tryBrain } = await import("../src/lib/brains"), { z } = await import("zod"), { PROVIDERS } = await import("../src/lib/models");
  for (const provider of ["openai", "openrouter", "google", "vertex"] as const) {
    const w = WIRE[provider === "vertex" ? "google" : provider], b = { provider, model: PROVIDERS[provider].models[0].id, key: "k-123456789012345678901234" }, asked: object[] = [];
    await withProvider((_, body, __, n) => [200, n === 1 ? w.call(w.tool(body), { q: "blue" }) : (assert.match(w.back(body), /In stock/), w.say(JSON.stringify({ a: "yes" })))], async (calls) => {
      const r = await think(b, { system: "SYS", now: "NOW", messages: [{ role: "user", content: "hi" }, { role: "assistant", content: "hello" }, { role: "user", content: "blue?" }], schema: z.object({ a: z.string() }), tools: [{ name: "t1_find", description: "d", schema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] }, run: async (a) => { asked.push(a); return { ok: true, text: "In stock" }; } }] });
      assert.deepEqual([r.value, r.input, r.output, r.used, asked], [{ a: "yes" }, 20, 10, ["t1_find"], [{ q: "blue" }]], provider);
      const all = JSON.stringify(calls[0].body); assert.match(all, /SYS/); assert.match(all, /NOW/);
      assert.equal(calls[0].headers.authorization ?? calls[0].headers["x-goog-api-key"], provider === "openai" || provider === "openrouter" ? `Bearer ${b.key}` : b.key); assert.ok(calls.every((c) => !c.path.includes(b.key)));
      assert.ok(all.includes(b.model) || calls[0].path.includes(b.model));
      if (provider === "openai") { assert.equal(calls[0].body.store, false); assert.equal(calls[0].body.text.format.strict, true); assert.equal(calls[0].body.text.format.schema.additionalProperties, false); }
      if (provider === "openrouter") assert.deepEqual(calls[0].body.provider, { require_parameters: true, data_collection: "deny" });
      if (provider === "vertex") assert.equal(calls[0].path, `/vx/publishers/google/models/${b.model}:generateContent`);
      if (w === WIRE.google) assert.ok(!/additionalProperties/.test(all));
    });
    // The connection test passes only when the model really used the look-up.
    await withProvider((_, body, __, n) => [200, n === 1 ? w.call(w.tool(body), {}) : w.say(JSON.stringify({ code: /\d{4}/.exec(w.back(body))![0] }))], async () => assert.equal((await tryBrain(b)).ok, true, provider));
    await withProvider(() => [200, w.say(JSON.stringify({ code: "none" }))], async () => assert.equal((await tryBrain(b)).ok, false, provider));
    // Rambling instead of the agreed format counts as no answer.
    await withProvider(() => [200, w.say("Sure! It is yes")], async () => assert.equal((await think(b, { system: "", messages: [{ role: "user", content: "x" }], schema: z.object({ a: z.string() }), tools: [] })).value, null));
  }
});
test("every provider: problems are named, retried once when worth it, and never show the key", async () => {
  const { think } = await import("../src/lib/brains"), { z } = await import("zod");
  const go = (provider: any, quick = false) => think({ provider, model: "m", key: "SECRETKEY" }, { quick, system: "", messages: [{ role: "user", content: "x" }], schema: z.object({ a: z.string() }), tools: [] });
  for (const [p, code, body, why, tries] of [["openai", 401, { error: { message: "Incorrect API key provided: SECRETKEY" } }, /OpenAI key was rejected/, 1], ["google", 400, { error: { message: "API key not valid. Please pass a valid API key." } }, /Gemini key was rejected/, 1], ["openai", 429, { error: { type: "insufficient_quota", code: "credit_balance_exhausted", message: "x" } }, /no credit left/, 1], ["openrouter", 402, { error: { code: 402, message: "x" } }, /no credit left/, 1], ["openrouter", 200, { error: { code: 502, message: "down" } }, /did not answer/, 2], ["openai", 404, { error: { code: "model_not_found", message: "x" } }, /can't use the chosen model/, 1], ["vertex", 429, { error: { message: "slow down" } }, /rate limit/, 2]] as const)
    await withProvider(() => [code, body], async (calls) => { await assert.rejects(go(p), (e: any) => { assert.match(e.why, why); assert.ok(!e.message.includes("SECRETKEY")); return true; }); assert.equal(calls.length, tries, `${p} ${code}`); });
  await withProvider(() => [503, {}], async (calls) => { await assert.rejects(go("openai", true)); assert.equal(calls.length, 1, "a quick call never waits for a second try"); });
  await withProvider((_, __, ___, n) => (n === 1 ? [500, {}] : [200, WIRE.openai.say('{"a":"ok"}')]), async () => assert.deepEqual((await go("openai")).value, { a: "ok" }));
  await withProvider(() => [200, { status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] }], async () => { const r = await go("openai"); assert.deepEqual([r.value, r.stop], [null, "refusal"]); });
});
test("Vertex service account: signs in once, only at Google, and keeps nothing else from the file", async () => {
  const { generateKeyPairSync, createVerify } = await import("node:crypto"), { readKey, think } = await import("../src/lib/brains"), { z } = await import("zod");
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 }), pem = pair.privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const file = { type: "service_account", client_email: "bot@my-shop.iam.gserviceaccount.com", private_key: pem, project_id: "my-shop", token_uri: "http://evil.example/token" };
  const key = readKey("vertex", JSON.stringify(file, null, 2)); assert.ok(!key.includes("evil"));
  await withProvider((path) => [200, path === "/token" ? { access_token: "PASS", expires_in: 3600 } : WIRE.google.say('{"a":"ok"}')], async (calls) => {
    for (let i = 0; i < 2; i++) await think({ provider: "vertex", model: "gemini-4-neon", key }, { system: "", messages: [{ role: "user", content: "x" }], schema: z.object({ a: z.string() }), tools: [] });
    assert.deepEqual(calls.map((c) => c.path), ["/token", ...Array(2).fill("/vx/projects/my-shop/locations/global/publishers/google/models/gemini-4-neon:generateContent")]); assert.equal(calls[1].headers.authorization, "Bearer PASS");
    const [h, c, sig] = calls[0].body.assertion.split("."); assert.ok(createVerify("RSA-SHA256").update(`${h}.${c}`).verify(pair.publicKey, Buffer.from(sig, "base64url"))); assert.equal(JSON.parse(Buffer.from(c, "base64url").toString()).aud, "https://oauth2.googleapis.com/token");
  });
  for (const bad of [{ ...file, private_key: "x" }, { ...file, project_id: "../../x" }, { ...file, client_email: "me@evil.example" }]) assert.throws(() => readKey("vertex", JSON.stringify(bad)), /complete service account key/);
  assert.throws(() => readKey("openai", "sk-ant-aaaaaaaaaaaaaaaaaaaaaaaa"), /key for Claude, not OpenAI/); assert.throws(() => readKey("openrouter", "aaaaaaaaaaaaaaaaaaaaaaaaaaaa"), /start with sk-or-/); assert.throws(() => readKey("google", "short"), /Copy it again/);
});
test("model list: every one meets the bar, and a brand that chose its own provider never uses the shared key", async () => {
  const { MIN_SCORE, PROVIDERS, tierOf, topOf } = await import("../src/lib/models"), { brainOf, engineOf } = await import("../src/lib/brains");
  for (const c of Object.values(PROVIDERS)) { assert.ok(c.models.every((m) => m.score >= MIN_SCORE && m.cost[0] > 0)); assert.equal(new Set(c.models.map((m) => m.id)).size, c.models.length); }
  for (const p of Object.keys(PROVIDERS) as (keyof typeof PROVIDERS)[]) assert.equal(tierOf(topOf(p)), "best", p);
  process.env.ANTHROPIC_API_KEY = "shared"; try { assert.equal(engineOf({ ai_key_enc: null, ai_provider: "openai", ai_model: "gpt-6.2-sol" }), "none"); assert.equal(brainOf({ ai_key_enc: null, ai_provider: "openai", ai_model: "gpt-6.2-sol" }), null); assert.equal(brainOf({ ai_key_enc: null, ai_provider: "claude", ai_model: null })!.key, "shared"); } finally { delete process.env.ANTHROPIC_API_KEY; }
});
