import { alarm } from "./alarm";
import { sql, type Db } from "./db";
import { DEMO_PEOPLE } from "./golive";
import { pushAlert } from "./push";
import { enqueue } from "./queue";
import { alertAdmins } from "./routing";
import { thisMonth } from "./game";
import { UserError } from "./outbound";
import type { Provider } from "./models";
import type { Workspace } from "./types";

export interface Client {
  id: string; slug: string; domain: string | null; brand_name: string; brand_color: string; active: boolean; wa_mode: string; logo_file: string | null; created_at: Date; ai_cap: number | null; ai_enabled: boolean; own_key: boolean; ai_provider: Provider; ai_model: string | null; timezone: string; currency: string;
  people: number; numbers: number; down: string[]; refused: boolean; late: number; oldest: Date | null; failed: number; heard: Date | null; delivered: boolean; answers: number; todo: number; templates: number; chats: number; tokens: number; ai_replies: number; paid: number; tools_down: string[];
}
export async function clients(db: Db = sql, id?: string): Promise<Client[]> {
  const rows = await db<Client[]>`select w.id, w.slug, w.domain, w.brand_name, w.brand_color, w.active, w.wa_mode, w.logo_file, w.created_at, w.ai_cap, w.ai_enabled, w.ai_key_enc is not null as own_key, w.ai_provider, w.ai_model, w.timezone, w.currency, w.wa_mode = 'cloud' and w.hook_bad_n >= 3 as refused,
      (select count(*)::int from memberships m join users u on u.id = m.user_id where m.workspace_id = w.id and not u.email = any(${DEMO_PEOPLE})) as people,
      n.numbers, n.down, l.late, l.oldest, l.heard, l.chats, f.answers, f.todo, a.tokens, a.ai_replies,
      (select count(*)::int from messages where workspace_id = w.id and direction = 'out' and status = 'failed' and created_at > now() - interval '24 hours') as failed,
      exists (select 1 from messages where workspace_id = w.id and direction = 'out' and sender in ('agent','ai') and status in ('delivered','read') and created_at > w.connected_at) as delivered,
      (select count(*)::int from messages where workspace_id = w.id and billable and created_at >= date_trunc('month', now() at time zone w.timezone) at time zone w.timezone) as paid,
      (select coalesce(array_agg(name order by name), '{}') from tool_servers where workspace_id = w.id and enabled and alerted) as tools_down,
      (select count(*)::int from templates where workspace_id = w.id and status = 'APPROVED') as templates
    from workspaces w
    left join lateral (select count(*)::int as numbers, coalesce(array_agg(label order by label) filter (where health = 'down'), '{}') as down from numbers where workspace_id = w.id and active) n on true
    left join lateral (select count(*) filter (where status = 'open' and target_at < now())::int as late, min(target_at) filter (where status = 'open' and target_at < now()) as oldest, max(last_inbound_at) filter (where last_inbound_at > w.connected_at) as heard, count(*) filter (where last_inbound_at > now() - interval '30 days')::int as chats from conversations where workspace_id = w.id) l on true
    left join lateral (select count(*) filter (where answer not like '[Add%')::int as answers, count(*) filter (where answer like '[Add%')::int as todo from faqs where workspace_id = w.id) f on true
    left join lateral (select coalesce(sum(input_tokens + output_tokens), 0)::float8 as tokens, count(*) filter (where action = 'reply' and input_tokens > 0)::int as ai_replies from ai_runs where workspace_id = w.id and created_at >= date_trunc('month', now() at time zone w.timezone) at time zone w.timezone) a on true
    ${id ? db`where w.id = ${id}` : db``} order by w.created_at`;
  return rows.map((r) => ({ ...r, ai_cap: r.ai_cap === null ? null : Number(r.ai_cap) }));
}

/** What still has to be done before a brand can go live. `to` is the page that fixes it. */
export const checklist = (c: Client) => [
  { done: c.wa_mode === "cloud" && c.numbers > 0, label: "Connect WhatsApp", to: "/settings/whatsapp" },
  { done: c.wa_mode === "cloud" && !!c.heard, label: "Send a WhatsApp message to your number, and see it arrive", to: "/inbox" },
  { done: c.wa_mode === "cloud" && c.delivered, label: "Reply, and see it delivered", to: "/inbox" },
  { done: c.people > 1, label: "Invite the team", to: "/settings/team" },
  { done: c.answers > 0 && !c.todo, label: c.todo ? `Write ${c.todo} missing answers` : "Add common questions", to: "/ai" },
  { done: c.wa_mode === "cloud" && c.templates > 0, label: "Get a message template approved", to: "/settings/templates" },
  { done: !!c.logo_file, label: "Add the brand's logo", to: "/settings" },
];
/** Things that are costing this brand replies right now, worst first. */
export function problems(c: Client): { text: string; to: string }[] {
  if (!c.active) return [];
  const out = [];
  if (c.refused) out.push({ text: "Customer messages are being refused. The app secret doesn't match Meta's", to: "/settings/whatsapp" });
  if (c.down.length) out.push({ text: `${c.down.join(", ")} can't send messages`, to: "/settings/whatsapp" });
  if (c.tools_down.length) out.push({ text: `No answer from ${c.tools_down.join(", ")}, so lookups there fail`, to: "/settings/tools" });
  if (c.failed) out.push({ text: `${c.failed} ${c.failed === 1 ? "message" : "messages"} failed in the last 24 hours`, to: "/inbox?f=failed" });
  if (c.late) out.push({ text: `${c.late} ${c.late === 1 ? "customer is" : "customers are"} waiting past the reply target`, to: "/performance" });
  if (c.ai_cap && c.tokens >= c.ai_cap * 0.8) out.push({ text: c.tokens >= c.ai_cap ? "AI limit reached. Only saved answers are sent, and people handle the rest" : `${Math.floor((c.tokens / c.ai_cap) * 100)}% of this month's AI limit is used`, to: "" });
  return out;
}

/** Tells the people who run this install, on their phones. Never include a customer's name or words. */
export async function alertAgency(db: Db, wsId: string, text: string) {
  const [w] = await db`select brand_name from workspaces where id = ${wsId}`;
  // Someone who is also an admin of this brand already gets the brand's own alert.
  const who = await db`select u.id from users u where u.is_agency_admin and exists (select 1 from push_devices d where d.user_id = u.id) and not exists (select 1 from memberships m where m.workspace_id = ${wsId} and m.user_id = u.id and m.role in ('owner','admin'))`;
  if (who.length) await enqueue(db, "push", { workspaceId: wsId, users: who.map((u) => u.id), text: `${w.brand_name}: ${text}`.slice(0, 200), agency: true }, { priority: 30 });
}
let blind = 0;
/** The worker can't report its own death, so the web server watches it. Says so once, and once more when it's back. */
export async function watchWorker(send: typeof pushAlert = pushAlert, shout: (t: string) => Promise<unknown> = alarm) {
  let r: any;
  try { [r] = await sql`select (select extract(epoch from now() - at)::int from worker_heartbeat) as age, (select 1 from app_state where name = 'stalled') as told, (select id from workspaces order by created_at limit 1) as ws`; }
  catch (e) {
    // With the database gone nothing in here can alert anyone, so this one goes out another way. Three misses in a row, so a restart stays quiet.
    if (++blind === 3) await shout("The database can't be reached. Messages have stopped for every brand.");
    throw e;
  }
  if (blind >= 3) await shout("The database is back.");
  blind = 0;
  if (!r.ws || r.age === null) return;
  const down = r.age > 180, back = r.age < 30 && r.told;
  if (!(down && !r.told) && !back) return;
  const [mine] = down ? await sql`insert into app_state (name) values ('stalled') on conflict do nothing returning name` : await sql`delete from app_state where name = 'stalled' returning name`;
  if (!mine) return;
  const text = down ? "Messages have stopped for every brand. The worker isn't running." : "Messages are moving again.";
  await shout(text);
  const users = (await sql`select id from users where is_agency_admin`).map((u) => u.id as string);
  await send({ workspaceId: r.ws, users, agency: true, text });
}

/** A monthly token limit as typed. Empty means no limit. */
export function readCap(raw: string): number | null {
  const t = raw.replace(/[,\s]/g, ""), n = Number(t);
  if (!t) return null;
  if (!/^\d+$/.test(t) || n > 1e12) throw new UserError("Enter a number of tokens.");
  if (n < 1000) throw new UserError("Set at least 1,000 tokens, or leave it empty for no limit.");
  return n;
}
/** Tokens used this month, against the company's limit. A few replies already under way can go slightly over. */
export async function aiUse(db: Db, ws: Pick<Workspace, "id" | "timezone" | "ai_cap">) {
  const cap = ws.ai_cap === null ? null : Number(ws.ai_cap);
  if (!cap) return { cap: null, used: 0, over: false };
  const [r] = await db`select coalesce(sum(input_tokens + output_tokens), 0)::float8 as used from ai_runs where workspace_id = ${ws.id} and created_at >= date_trunc('month', now() at time zone ${ws.timezone}) at time zone ${ws.timezone}`;
  return { cap, used: r.used as number, over: r.used >= cap };
}
/** Tells the brand's admins once at 80% and once at the limit, each month. */
export async function warnAiUse(ws: Pick<Workspace, "id" | "timezone" | "ai_cap">) {
  const { cap, used } = await aiUse(sql, ws);
  if (!cap || used < cap * 0.8) return;
  const mark = `${thisMonth(ws.timezone)}:${used >= cap ? 2 : 1}`;
  const [first] = await sql`update workspaces set ai_cap_alerted = ${mark} where id = ${ws.id} and coalesce(ai_cap_alerted, '') < ${mark} returning id`;
  if (first) await alertAdmins(sql, ws.id, used >= cap ? "This month's AI limit is used up. Customers now get saved answers or a person." : "80% of this month's AI limit is used.");
}
