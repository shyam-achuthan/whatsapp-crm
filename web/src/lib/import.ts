import type { Ctx } from "./auth";
import { conversationFor, matchContact, pickNumber } from "./contacts";
import { sha256 } from "./crypto";
import { sql, type Db } from "./db";
import { logDeal, setCredit, type DealRow } from "./deals";
import { UserError } from "./outbound";
import type { Workspace } from "./types";
import { normalizePhone, parseCsv, parseTags, SHORTENED } from "./util";

const YES = /^(yes|y|true|1|opted_in|opted in)$/i, NO = /^(no|n|false|0|opted_out|opted out|stop|unsubscribed?)$/i;
const COLUMNS = { phone: ["phone"], name: ["name"], email: ["email"], company: ["company"], tags: ["tags"], source: ["source"], consent: ["opt_in", "consent"], consentDate: ["opt_in_date", "consent_date"], consentSource: ["opt_in_source", "consent_source"], owner: ["owner_email"], deal: ["deal"], stage: ["stage"], value: ["value"], wonOn: ["won_on"] } as const;
type Col = keyof typeof COLUMNS;
interface Stage { id: string; name: string; kind: string }
export interface ImportFile { rows: string[][]; get: (r: string[], c: Col) => string; has: (c: Col) => boolean }

export function readImport(text: string): ImportFile {
  const [head, ...rows] = parseCsv(text), names = (head ?? []).map((h) => h.trim().toLowerCase());
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, v]) => [k, v.map((n) => names.indexOf(n)).find((i) => i >= 0) ?? -1])) as Record<Col, number>;
  if (at.phone < 0) throw new UserError('The file needs a header row with a "phone" column.');
  if (rows.length > 20000) throw new UserError("Import up to 20,000 contacts at a time.");
  return { rows, get: (r, c) => (at[c] < 0 ? "" : (r[at[c]] ?? "").trim()), has: (c) => at[c] >= 0 };
}
/** A real calendar date that isn't in the future. Other formats are refused, because 03/04 means different days in different countries. */
export function pastDay(s: string, today: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s > today) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === s ? s : null;
}
const about = async (db: Db, ws: Workspace) => ({
  stages: await db<Stage[]>`select id, name, kind from stages where workspace_id = ${ws.id} order by position`,
  people: new Map((await db`select lower(u.email) as email, u.id from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id}`).map((r) => [r.email as string, r.id as string])),
  today: new Intl.DateTimeFormat("en-CA", { timeZone: ws.timezone }).format(new Date()),
});
type About = Awaited<ReturnType<typeof about>>;
/** The deal on this row, a reason it can't be used, or null when there is none. */
export function dealOn(f: ImportFile, r: string[], a: Pick<About, "stages" | "today">) {
  const title = f.get(r, "deal").slice(0, 200), wonOn = f.get(r, "wonOn"), name = f.get(r, "stage"), raw = f.get(r, "value"), sum = raw.startsWith(".") ? raw : raw.replace(/^[^\d-]+/, "");
  if (!title && !wonOn && !name && !raw) return null;
  // 1.200,50 could be read as 1.2, so a comma that isn't a thousands separator is refused.
  const value = !raw ? 0 : /,\d{1,2}$|\.\d*,/.test(sum) ? NaN : Number(sum.replace(/[\s,]/g, ""));
  if (!Number.isFinite(value) || value < 0 || value > 1e12) return `"${raw.slice(0, 20)}" isn't an amount`;
  const stage = name ? a.stages.find((s) => s.name.toLowerCase() === name.toLowerCase()) : a.stages.find((s) => s.kind === (wonOn ? "won" : "open"));
  if (!stage) return `no stage called "${name.slice(0, 30)}"`;
  if (stage.kind === "lost") return "lost deals aren't brought across";
  if (stage.kind === "won" && !wonOn) return "a won deal needs won_on";
  if (stage.kind === "open" && wonOn) return "won_on is set, but the stage isn't won";
  if (wonOn && !pastDay(wonOn, a.today)) return `won_on "${wonOn.slice(0, 20)}" must be a past date like 2026-03-31`;
  return { title, value, stage, wonOn: wonOn || null };
}

export interface ImportCheck { fresh: number; known: number; bad: number; twice: number; cut: number; wrong: { row: number; value: string }[]; out: number; no: number; consent: boolean; deals: number; won: number; dealsBad: number; dealsWrong: { row: number; value: string }[]; strangers: string[]; undated: number }
export async function checkImport(ws: Workspace, f: ImportFile): Promise<ImportCheck> {
  const a = await about(sql, ws), seen = new Set<string>(), strangers = new Set<string>();
  const c = { bad: 0, twice: 0, cut: 0, no: 0, deals: 0, won: 0, dealsBad: 0, undated: 0 }, wrong: ImportCheck["wrong"] = [], dealsWrong: ImportCheck["wrong"] = [];
  f.rows.forEach((r, i) => {
    const raw = f.get(r, "phone"), phone = normalizePhone(raw, ws.dial_code);
    if (!phone) { c.bad++; if (SHORTENED.test(raw)) c.cut++; if (wrong.length < 5) wrong.push({ row: i + 2, value: raw || "empty" }); return; }
    if (seen.has(phone)) c.twice++;
    seen.add(phone);
    if (NO.test(f.get(r, "consent"))) c.no++;
    if (f.get(r, "consentDate") && !pastDay(f.get(r, "consentDate"), a.today)) c.undated++;
    const who = f.get(r, "owner").toLowerCase();
    if (who && !a.people.has(who)) strangers.add(who);
    const d = dealOn(f, r, a);
    if (typeof d === "string") { c.dealsBad++; if (dealsWrong.length < 5) dealsWrong.push({ row: i + 2, value: d }); } else if (d) { c.deals++; if (d.wonOn) c.won++; }
  });
  const phones = [...seen], [{ known }] = await sql`select count(*)::int as known from (select wa_id from contacts where workspace_id = ${ws.id} union select wa_id from contact_ways where workspace_id = ${ws.id}) x where wa_id = any(${phones})`;
  const [{ out }] = await sql`select count(*)::int as out from (select wa_id from contacts where workspace_id = ${ws.id} and wa_id = any(${phones}) and opt_in = 'opted_out' union select p from unnest(${phones}::text[]) p join stops s on s.workspace_id = ${ws.id} and s.phone_hash = encode(sha256(convert_to(p, 'UTF8')), 'hex')) x`;
  return { ...c, fresh: phones.length - known, known, wrong, dealsWrong, out, consent: f.has("consent"), strangers: [...strangers].slice(0, 5) };
}

/** Saves the file. Importing the same file again changes nothing twice: a deal is known by its customer, title, amount and date. */
export async function runImport(c: Pick<Ctx, "ws" | "user">, f: ImportFile, fileName: string, optIn: boolean) {
  const { ws } = c, a = await about(sql, ws), file = `File "${fileName.slice(0, 80)}"`;
  const n = { added: 0, updated: 0, bad: 0, deals: 0 };
  // In batches, so customers writing in meanwhile are never kept waiting for a big file.
  for (let from = 0; from < f.rows.length; from += 500) await sql.begin(async (tx) => {
    for (const r of f.rows.slice(from, from + 500)) {
      const get = (k: Col) => f.get(r, k), phone = normalizePhone(get("phone"), ws.dial_code);
      if (!phone) { n.bad++; continue; }
      const { contact, created } = await matchContact(tx, ws.id, { waId: phone, name: get("name").slice(0, 200) }, "import");
      const said = get("consent"), refuse = NO.test(said) && contact.opt_in !== "opted_out";
      const grant = optIn && contact.opt_in === "unknown" && !refuse && (!f.has("consent") || YES.test(said)); // Never overrides a STOP.
      const day = pastDay(get("consentDate"), a.today), how = get("consentSource").slice(0, 200);
      const when = day ? tx`${day}::date::timestamp at time zone ${ws.timezone}` : tx`now()`;
      const proof = `${how ? `${how}. ` : ""}${file}, confirmed by ${c.user.name}`;
      await tx`update contacts set email = coalesce(nullif(${get("email")}, ''), email), company = coalesce(nullif(${get("company")}, ''), company), lead_source = case when lead_source = '' then ${get("source").slice(0, 80)} else lead_source end,
        tags = ${[...new Set([...contact.tags, ...parseTags(get("tags"))])]} ${grant ? tx`, opt_in = 'opted_in', opt_in_at = ${when}, opt_in_source = ${proof}` : refuse ? tx`, opt_in = 'opted_out', opt_in_at = ${when}, opt_in_source = ${file}` : tx``} where id = ${contact.id}`;
      if (created) n.added++; else n.updated++;
      const owner = a.people.get(get("owner").toLowerCase()) ?? null;
      // Someone they already talk to here isn't replaced. A closed, empty chat remembers whose customer this is, so their first message goes to that person.
      if (owner) await tx`update conversations set owner_id = case when owner_id is null or (assignee_id is null and last_inbound_at is null) then ${owner} else owner_id end where id = ${(await conversationFor(tx, ws.id, contact.id, await pickNumber(tx, ws.id, contact.id, owner), "closed")).id}`;
      const d = dealOn(f, r, a);
      if (!d || typeof d === "string") continue;
      const ref = `import:${sha256([phone, d.title, d.value, d.wonOn ?? ""].join("|")).slice(0, 32)}`;
      const at = d.wonOn ? tx`(${d.wonOn}::date + time '12:00') at time zone ${ws.timezone}` : tx`null::timestamptz`;
      // Written directly: an old sale must not alert the team or other systems, or count for this month.
      const [row] = await tx<DealRow[]>`insert into deals (workspace_id, contact_id, stage_id, title, value, source, owner_id, ref, won_at, created_at, moved_at)
        values (${ws.id}, ${contact.id}, ${d.stage.id}, ${d.title || contact.name || "Deal"}, ${d.value}, coalesce(nullif(${get("source").slice(0, 80)}, ''), 'Imported'), ${owner}, ${ref}, ${at}, coalesce(least(${at}, now()), now()), coalesce(least(${at}, now()), now())) on conflict (workspace_id, ref) where ref is not null do nothing returning *`;
      if (!row) continue;
      await logDeal(tx, row, "created", file);
      if (d.wonOn) { await logDeal(tx, row, "won", d.stage.name); if (owner) await setCredit(tx, row, owner, []); }
      n.deals++;
    }
  });
  return n;
}
