/** Which deals someone is looking at. Kept in the address, so a view can be bookmarked, shared and exported exactly as it is shown. */
export const PERIODS = { today: "Today", week: "This week", "last-week": "Last week", month: "This month", "last-month": "Last month", quarter: "This quarter", "last-quarter": "Last quarter", year: "This year", "last-year": "Last year", custom: "Choose dates" } as const;
export const BASES = { added: "Date added", closed: "Date won or lost", due: "Follow-up date" } as const;
export const SORTS = ["title", "stage", "value", "owner", "winner", "received", "added", "due", "closed"] as const;
export type Basis = keyof typeof BASES;
export type Sort = (typeof SORTS)[number];
/** Whole days in the business's time zone, both included. An empty end is open. */
export interface Span { from: string; to: string }
export interface DealView { view: "board" | "table"; who: string; q: string; when: string; from: string; to: string; by: Basis; stage: string; sort: Sort; down: boolean; page: number }

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
export const isDay = (s: string) => /^(19|20|21)\d{2}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(+new Date(s)) && new Date(s).toISOString().slice(0, 10) === s;
/** The dates behind a choice such as "last month". Weeks start on Monday, quarters in January, April, July and October. */
export function spanOf(when: string, today: string, from = "", to = ""): Span | null {
  const [y, m, d] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10))], monday = d - ((new Date(today).getUTCDay() + 6) % 7), q = m - (m % 3);
  switch (when) {
    case "today": return { from: today, to: today };
    case "week": return { from: iso(y, m, monday), to: iso(y, m, monday + 6) };
    case "last-week": return { from: iso(y, m, monday - 7), to: iso(y, m, monday - 1) };
    case "month": return { from: iso(y, m, 1), to: iso(y, m + 1, 0) };
    case "last-month": return { from: iso(y, m - 1, 1), to: iso(y, m, 0) };
    case "quarter": return { from: iso(y, q, 1), to: iso(y, q + 3, 0) };
    case "last-quarter": return { from: iso(y, q - 3, 1), to: iso(y, q, 0) };
    case "year": return { from: iso(y, 0, 1), to: iso(y, 12, 0) };
    case "last-year": return { from: iso(y - 1, 0, 1), to: iso(y, 0, 0) };
    case "custom": { const a = isDay(from) ? from : "", z = isDay(to) ? to : ""; return !a && !z ? null : a && z && a > z ? { from: z, to: a } : { from: a, to: z }; }
    default: return null;
  }
}
const say = (d: string, year: boolean) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(year && { year: "numeric" }), timeZone: "UTC" });
export const spanText = (s: Span) => (!s.to ? `from ${say(s.from, true)}` : !s.from ? `up to ${say(s.to, true)}` : s.from === s.to ? `on ${say(s.to, true)}` : `${say(s.from, s.from.slice(0, 4) !== s.to.slice(0, 4))} to ${say(s.to, true)}`);

type Raw = Record<string, string | string[] | undefined>;
export function readView(p: Raw, today: string): DealView & { span: Span | null } {
  const g = (k: string) => { const v = p[k]; return (Array.isArray(v) ? v[0] : v) ?? ""; }, when = Object.hasOwn(PERIODS, g("when")) ? g("when") : "", span = spanOf(when, today, g("from"), g("to")), by = span && Object.hasOwn(BASES, g("by")) ? (g("by") as Basis) : "added";
  const s = g("sort"), key = SORTS.find((x) => x === s.replace(/^-/, "")), page = Math.min(1e6, Math.floor(Number(g("page")))) || 1;
  return { view: g("view") === "table" ? "table" : "board", who: g("who"), q: g("q").trim().slice(0, 100), when: span ? when : "", from: when === "custom" ? (span?.from ?? "") : "", to: when === "custom" ? (span?.to ?? "") : "", by, stage: /^[0-9a-f-]{36}$/.test(g("stage")) ? g("stage") : "",
    // Without a choice, what the dates are about comes first.
    sort: key ?? by, down: key ? s.startsWith("-") : by !== "due", page: Math.max(1, page), span };
}
/** The address of a view with something changed. Any change starts again on the first page. */
export function viewUrl(v: DealView, change: Partial<DealView> = {}, path = "/pipeline") {
  const n = { ...v, page: 1, ...change }, q = new URLSearchParams(), put = (k: string, x: string) => { if (x) q.set(k, x); };
  put("view", n.view === "table" ? "table" : ""); put("who", n.who); put("q", n.q); put("when", n.when);
  if (n.when) put("by", n.by === "added" ? "" : n.by);
  if (n.when === "custom") { put("from", n.from); put("to", n.to); }
  if (n.view === "table") { put("stage", n.stage); const own = n.when ? n.by : "added"; if (n.sort !== own || n.down !== (own !== "due")) put("sort", (n.down ? "-" : "") + n.sort); if (n.page > 1) put("page", String(n.page)); }
  return `${path}${q.size ? `?${q}` : ""}`;
}
