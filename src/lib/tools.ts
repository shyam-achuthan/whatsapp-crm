import { isIP } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import { fetch as rawFetch } from "undici";
import { decrypt } from "./crypto";
import { sql, type Json } from "./db";
import { UserError } from "./outbound";
import { alertAdmins } from "./routing";
import { inside, isPrivate, outside } from "./outgoing-webhooks";

export interface ToolServer { id: string; workspace_id: string; name: string; url: string; headers_enc: string | null; enabled: boolean; last_ok: boolean | null; last_note: string | null; last_at: Date | null }
export interface Schema { type: "object"; properties?: Record<string, any>; required?: string[]; [k: string]: unknown }
export interface Tool {
  id: string; workspace_id: string; server_id: string; name: string; title: string; description: string; input_schema: Schema; access: "off" | "team" | "ai"; read_only: boolean;
  phone_param: string | null; phone_plus: boolean; same_for_all: boolean; changed: boolean;
}
const CALL_MS = 15_000, MAX_TEXT = 12_000;

// ---- Reaching the server ----
/** Hosts on the private network that whoever runs this installation has allowed by name. */
const trusted = (host: string) => (process.env.PRIVATE_TOOL_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean).includes(host);
export function checkToolUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new UserError("Enter the full address, such as https://shop.example.com/mcp"); }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (u.username || u.password) throw new UserError("Put the token in its own field, not in the address.");
  if (trusted(host)) return u;
  if (u.protocol !== "https:") throw new UserError("The address must start with https://");
  if (isIP(host) && isPrivate(host)) throw new UserError("That address is on a private network.");
  return u;
}
const safeFetch = ((url: string | URL, init?: RequestInit) => {
  const u = checkToolUrl(String(url));
  // Redirects are not followed: they could carry the token to another host.
  return rawFetch(u, { ...(init as any), redirect: "manual", dispatcher: trusted(u.hostname) ? inside : outside });
}) as unknown as typeof fetch;

async function withServer<T>(s: Pick<ToolServer, "url" | "headers_enc">, fn: (c: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name: "whatsapp-crm", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(checkToolUrl(s.url), { fetch: safeFetch as any, requestInit: { headers: s.headers_enc ? JSON.parse(decrypt(s.headers_enc)) : {} } });
  try {
    await client.connect(transport, { timeout: CALL_MS });
    return await fn(client);
  } finally {
    await Promise.race([transport.terminateSession().catch(() => {}), new Promise((r) => setTimeout(r, 1000))]);
    await client.close().catch(() => {});
  }
}
export function why(e: unknown): string {
  if (e instanceof UserError) return e.message;
  const m = [(e as any)?.message, (e as any)?.cause?.message].filter(Boolean).join(": ");
  if (/private network/.test(m)) return "That address is on a private network.";
  if (/\b401\b|\b403\b|unauthori[sz]ed|forbidden/i.test(m)) return "The server rejected the token.";
  if (/timed? ?out|timeout/i.test(m)) return "The server took too long to answer.";
  if (/ENOTFOUND|ECONNREFUSED|EAI_AGAIN|fetch failed/i.test(m)) return "Could not reach the server. Check the address.";
  return `The server answered with an error: ${m.replace(/\s+/g, " ").slice(0, 160) || "unknown"}`;
}

// ---- Finding out what it offers ----
interface Found { name: string; title: string; description: string; input_schema: Schema; hint: boolean }
export const listTools = (s: Pick<ToolServer, "url" | "headers_enc">) => withServer(s, async (c) => {
  const out: Found[] = [];
  let cursor: string | undefined, pages = 0;
  do {
    const page = await c.listTools(cursor ? { cursor } : undefined, { timeout: CALL_MS });
    for (const t of page.tools) if (t.name.length <= 128) out.push({ name: t.name, title: (t.title || t.annotations?.title || t.name.replace(/[_-]+/g, " ").replace(/^./, (x) => x.toUpperCase())).slice(0, 80), description: (t.description ?? "").slice(0, 2000), input_schema: t.inputSchema as Schema, hint: t.annotations?.readOnlyHint === true });
    cursor = page.nextCursor;
  } while (cursor && out.length < 100 && ++pages < 20);
  return out.slice(0, 100);
});
/** New tools start switched off. If a tool that was in use changes its description or inputs, the AI stops using it until an admin looks again. */
export async function saveFound(s: Pick<ToolServer, "id" | "workspace_id">, found: Found[], drop = true) {
  await sql.begin(async (tx) => {
    for (const t of found) await tx`insert into tools (workspace_id, server_id, name, title, description, input_schema, read_only) values (${s.workspace_id}, ${s.id}, ${t.name}, ${t.title}, ${t.description}, ${tx.json(t.input_schema as Json)}, ${t.hint})
      on conflict (server_id, name) do update set title = excluded.title, description = excluded.description, input_schema = excluded.input_schema,
        changed = tools.changed or (tools.access <> 'off' and (tools.description, tools.input_schema) is distinct from (excluded.description, excluded.input_schema)),
        access = case when tools.access = 'ai' and (tools.description, tools.input_schema) is distinct from (excluded.description, excluded.input_schema) then 'team' else tools.access end`;
    // Only when someone is looking: a list that came back short at night must not cost a tool its settings.
    if (drop) await tx`delete from tools where server_id = ${s.id} and not name = any(${found.map((t) => t.name)})`;
    await tx`update tool_servers set read_at = now() where id = ${s.id}`;
  });
  await works(s);
}

// ---- Using it ----
/** Inputs a person or the AI may fill in. The customer's number is left out because we always set it. */
export function openSchema(t: Pick<Tool, "input_schema" | "phone_param">): Schema {
  const { [t.phone_param ?? ""]: _, ...properties } = t.input_schema.properties ?? {};
  return { ...t.input_schema, type: "object", properties, required: (t.input_schema.required ?? []).filter((r) => r !== t.phone_param) };
}
export const usable = (t: Pick<Tool, "phone_param">, phone: string | null) => !t.phone_param || !!phone;

/** After three failures in a row the admins hear about it once, and once more when it works again. */
async function broke(id: string, note: string) {
  const [s] = await sql`update tool_servers set last_ok = false, last_note = ${note}, last_at = now(), fails = fails + 1 where id = ${id} and enabled returning fails`;
  if (!s || s.fails < 3) return;
  const [now] = await sql`update tool_servers set alerted = true where id = ${id} and not alerted returning name, workspace_id`;
  if (now) await alertAdmins(sql, now.workspace_id, `${now.name} stopped answering, so lookups there fail. ${note}`);
}
async function works(s: Pick<ToolServer, "id">) {
  await sql`update tool_servers set last_ok = true, last_note = null, last_at = now(), fails = 0 where id = ${s.id}`;
  const [back] = await sql`update tool_servers set alerted = false where id = ${s.id} and alerted returning name, workspace_id`;
  if (back) await alertAdmins(sql, back.workspace_id, `${back.name} is answering again`);
}
/** Reads each server's list once a day, and a broken one every hour, so a changed tool or a dead server isn't first noticed by a customer. */
export async function sweepTools() {
  const list = await sql<ToolServer[]>`select s.* from tool_servers s join workspaces w on w.id = s.workspace_id where s.enabled and w.active and exists (select 1 from tools t where t.server_id = s.id and t.access <> 'off')
    and (s.read_at is null or s.read_at < now() - interval '1 day' or (s.fails > 0 and s.last_at < now() - interval '50 minutes')) order by s.read_at nulls first limit 50`;
  await Promise.all(list.map(async (s) => {
    let found: Found[];
    try { found = await listTools(s); } catch (e) { return broke(s.id, why(e)); }
    const changed = async () => (await sql`select title from tools where server_id = ${s.id} and changed order by title`).map((t) => t.title as string), before = await changed();
    await saveFound(s, found, false);
    const fresh = (await changed()).filter((t) => !before.includes(t));
    if (fresh.length) await alertAdmins(sql, s.workspace_id, `${fresh.join(", ")} changed on ${s.name}. The AI won't use ${fresh.length === 1 ? "it" : "them"} until you look`);
  }));
}
export async function runTool(t: Tool, args: Record<string, unknown>, by: { phone: string | null; conversationId?: string; userId?: string }): Promise<{ ok: boolean; text: string }> {
  const input = { ...args };
  if (t.phone_param) {
    if (!by.phone) return { ok: false, text: "This customer's phone number is hidden, so the lookup can't be made." };
    input[t.phone_param] = (t.phone_plus ? "+" : "") + by.phone;
  }
  const start = Date.now();
  let ok = false, text = "", error: string | null = null;
  try {
    const [s] = await sql<ToolServer[]>`select * from tool_servers where id = ${t.server_id} and workspace_id = ${t.workspace_id} and enabled`;
    if (!s) throw new UserError("This connection is switched off.");
    const r = await withServer(s, (c) => c.callTool({ name: t.name, arguments: input }, undefined, { timeout: CALL_MS }));
    const parts = (r.content as { type: string; text?: string; resource?: { text?: string } }[] | undefined ?? []).map((c) => c.text ?? c.resource?.text ?? `[${c.type}]`);
    text = (parts.join("\n") || (r.structuredContent ? JSON.stringify(r.structuredContent) : "No result")).slice(0, MAX_TEXT);
    ok = !r.isError;
    if (!ok) error = text.slice(0, 300);
    await works(s);
  } catch (e) {
    error = text = why(e);
    // An answer such as "that input is wrong" still comes from a server that works.
    if (e instanceof McpError && ![ErrorCode.RequestTimeout, ErrorCode.ConnectionClosed].includes(e.code)) await sql`update tool_servers set last_at = now() where id = ${t.server_id}`;
    else await broke(t.server_id, error);
  }
  await sql`insert into tool_calls (workspace_id, conversation_id, tool_id, tool, user_id, args, ok, error, ms) values (${t.workspace_id}, ${by.conversationId ?? null}, ${t.id}, ${t.title}, ${by.userId ?? null}, ${sql.json(input as Json)}, ${ok}, ${error}, ${Date.now() - start})`;
  if (by.conversationId) await sql`insert into conversation_events (workspace_id, conversation_id, kind, by_user, note) values (${t.workspace_id}, ${by.conversationId}, ${ok ? "lookup" : "lookup_failed"}, ${by.userId ?? null}, ${t.title})`;
  return { ok, text };
}
export const aiTools = async (wsId: string, phone: string | null) =>
  (await sql<Tool[]>`select t.* from tools t join tool_servers s on s.id = t.server_id where t.workspace_id = ${wsId} and t.access = 'ai' and s.enabled order by t.server_id, t.name limit 40`).filter((t) => usable(t, phone));
