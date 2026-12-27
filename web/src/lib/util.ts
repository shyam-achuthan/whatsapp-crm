export const WINDOW_MS = 24 * 3600 * 1000;
/** Meta only allows free-form messages within 24 hours of the customer's last message. */
export const windowOpen = (lastInbound: Date | string | null, now = Date.now()) =>
  !!lastInbound && now - new Date(lastInbound).getTime() < WINDOW_MS;

export const digits = (s: string) => s.replace(/\D/g, "");
/** How long a mobile number is without its country code, for places where people often leave the code out. */
const LOCAL: Record<string, number> = { "1": 10, "44": 10, "61": 9, "65": 8, "91": 10, "92": 10, "94": 9, "880": 10, "966": 9, "971": 9, "977": 10 };
/** 9.19877E+11: a spreadsheet dropped the last digits, so this is no longer anyone's number. */
export const SHORTENED = /\d\s*e\s*\+?\s*\d+\s*$/i;
/** Returns digits with country code, or null when it can't be a real number. code = the business's own country, added when the number was clearly typed without one. */
export function normalizePhone(s: string, code = ""): string | null {
  s = s.trim().replace(/(?<=\d)\.0+$/, "");
  if (SHORTENED.test(s)) return null;
  let d = digits(s).replace(/^00/, "");
  const full = /^\s*(\+|00)/.test(s), short = d.replace(/^0/, "");
  if (!full && code && short.length === LOCAL[code]) d = code + short;
  return d.length >= 8 && d.length <= 15 ? d : null;
}
export const parseTags = (s: string) =>
  [...new Set(s.split(/[,;]/).map((t) => t.trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 30);

export const countVars = (body: string) => Math.max(0, ...[...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1])));
export const fillVars = (body: string, vars: string[]) => body.replace(/\{\{(\d+)\}\}/g, (_, n) => vars[Number(n) - 1] ?? "");

/** Resolves broadcast/automation tokens such as {name} against a contact. */
export function personalize(t: string, c: { name: string; company?: string | null; wa_id?: string | null }): string {
  return t.replace(/\{(name|first_name|company|phone)\}/g, (_, k) =>
    k === "name" ? c.name || "there" : k === "first_name" ? c.name.split(" ")[0] || "there" : k === "company" ? c.company || "" : c.wa_id || "");
}

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Contrast between two colours, from 1 to 21. Text needs 4.5. */
export const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
/** Text colour for a brand's brand colour: white where that still looks right, otherwise ink. */
export const onColor = (hex: string) => (contrast(hex, "#ffffff") >= 4 ? "#ffffff" : "#221510");
/** A few middling colours are hard to read under white and ink alike. Those are made a touch darker or lighter where text sits on them. */
export function fillColor(hex: string): string {
  const white = onColor(hex) === "#ffffff", step = (v: number) => (white ? Math.max(0, Math.round(v * 0.985 - 0.2)) : Math.min(255, Math.round(v * 1.01 + 1)));
  let c = hex;
  for (let i = 0; i < 40 && contrast(c, onColor(hex)) < 4.5; i++) c = `#${[1, 3, 5].map((k) => step(parseInt(c.slice(k, k + 2), 16)).toString(16).padStart(2, "0")).join("")}`;
  return c;
}
export const isHex = (s: string) => /^#[0-9a-f]{6}$/i.test(s);

/** Minimal RFC 4180 parser: quoted fields, escaped quotes, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}
/** Escapes a CSV cell and defuses spreadsheet formulas, since names come from strangers. */
export function csvCell(v: unknown): string {
  if (typeof v === "number") return String(v); // A refund has to stay a number, or a sum skips it.
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

interface Hours { timezone: string; hours_start: number; hours_end: number; work_days: number[] }
const formats = new Map<string, Intl.DateTimeFormat>();
export function withinHours(ws: Hours, at = new Date()): boolean {
  let f = formats.get(ws.timezone);
  if (!f) formats.set(ws.timezone, (f = new Intl.DateTimeFormat("en-US", { timeZone: ws.timezone, weekday: "short", hour: "numeric", hourCycle: "h23" })));
  const p = f.formatToParts(at);
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.find((x) => x.type === "weekday")!.value);
  const hour = Number(p.find((x) => x.type === "hour")!.value);
  if (ws.hours_end > ws.hours_start) return ws.work_days.includes(day) && hour >= ws.hours_start && hour < ws.hours_end;
  // Open past midnight: the early hours belong to the day before.
  return hour >= ws.hours_start ? ws.work_days.includes(day) : hour < ws.hours_end && ws.work_days.includes((day + 6) % 7);
}
// Every time zone changes hour on a quarter-hour boundary, so opening status is constant within each step.
const STEP = 15 * 60_000, HORIZON = 14 * 86_400_000;
/** Moves forward by minutes that only count while the business is open. */
export function addWorkingMins(ws: Hours, from: Date, mins: number, always = false): Date {
  if (always || !ws.work_days.length) return new Date(from.getTime() + mins * 60_000);
  let t = from.getTime(), left = mins * 60_000;
  while (t < from.getTime() + HORIZON) {
    const next = (Math.floor(t / STEP) + 1) * STEP;
    if (withinHours(ws, new Date(t))) {
      if (left <= next - t) return new Date(t + left);
      left -= next - t;
    }
    t = next;
  }
  return new Date(t);
}
/** Seconds between two moments, counting only open hours unless always is set. */
export function workingSecs(ws: Hours, from: Date, to: Date, always = false): number {
  const a = from.getTime(), b = Math.max(a, to.getTime());
  if (always || !ws.work_days.length) return Math.round((b - a) / 1000);
  let sum = 0;
  for (let t = Math.max(a, b - HORIZON); t < b; ) {
    const next = Math.min((Math.floor(t / STEP) + 1) * STEP, b);
    if (withinHours(ws, new Date(t))) sum += next - t;
    t = next;
  }
  return Math.round(sum / 1000);
}

const HOLDING = /\b(just )?(one|1|a|ek|do|2|two)\s*(moment|min(ute)?s?|sec(ond)?s?)\b|\b(checking|let me check|let me see|will (check|call|get back|revert|update)|get(ting)? back to you|hold on|bear with|give me|(please|pls|plz|kindly) wait|ruk(o|iye|na)|check kar|dekh kar|dekhke|thoda (wait|time))\b|एक मिनट|रुकिए|रुको|चेक कर|देखकर बता/i;
const GREETING = /^(hi+|hello|hey|namaste|namaskar|good (morning|afternoon|evening))[\s,]*(there|sir|madam|ma'?am|ji|dear)?[\s,.!]*$/i;
/** "Hi sir, one moment" is polite but not an answer, so it shouldn't stop the reply clock. Anything longer, or with a question, counts as a reply. */
export const isHolding = (body: string) => { const t = body.trim(); return !!t && t.length <= 70 && !t.includes("?") && (GREETING.test(t) || HOLDING.test(t)); };
/** Half an hour after the business next opens on another day. In the small hours, "in the morning" means the one that is coming. */
export function nextMorning(ws: Hours, now = new Date()): Date {
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: ws.timezone }).format(d);
  const hour = (d: Date) => Number(new Intl.DateTimeFormat("en-US", { timeZone: ws.timezone, hour: "numeric", hourCycle: "h23" }).format(d));
  for (let t = (Math.floor(+now / STEP) + 1) * STEP; t < +now + HORIZON; t += STEP) if ((day(new Date(t)) !== day(now) || hour(now) < 6) && hour(new Date(t)) >= 6 && withinHours(ws, new Date(t))) return new Date(t + 30 * 60_000);
  return new Date(+now + 86_400_000);
}

export const deviceName = (a: string) => `${/iPhone|iPad/.test(a) ? "iPhone or iPad" : /Android/.test(a) ? "Android phone" : /Mac/.test(a) ? "Mac" : /Windows/.test(a) ? "Windows" : "Computer"}, ${/Edg\//.test(a) ? "Edge" : /Firefox|FxiOS/.test(a) ? "Firefox" : /Chrome|CriOS/.test(a) ? "Chrome" : /Safari/.test(a) ? "Safari" : "browser"}`;
/** The words around a blank in a template, so nobody has to know what {{1}} means: "Hi …, your order has". */
export function around(body: string, n: number): string {
  const [before, after = ""] = body.replace(/\s+/g, " ").split(`{{${n}}}`), tidy = (t: string) => t.replace(/\{\{\d+\}\}/g, "…");
  return `${tidy(before).split(" ").slice(-4).join(" ")}…${tidy(after).split(" ").slice(0, 4).join(" ")}`.trim();
}
/** The address tries are counted by. An IPv6 customer has billions, so those count by the network they come from. */
export function network(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip)?.[1];
  if (v4 || !ip.includes(":")) return (v4 ?? ip).slice(0, 60);
  const [head, tail] = ip.toLowerCase().split("%")[0].split("::"), left = head ? head.split(":") : [], right = tail ? tail.split(":") : [];
  const all = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":")}::/64`.slice(0, 60);
}
