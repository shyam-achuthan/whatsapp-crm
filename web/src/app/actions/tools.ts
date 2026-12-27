"use server";
import { z } from "zod";
import { openChat } from "@/lib/access";
import { act, str, uuid, type Result } from "@/lib/action";
import { encrypt } from "@/lib/crypto";
import { sql } from "@/lib/db";
import { UserError } from "@/lib/outbound";
import type { Contact } from "@/lib/types";
import { phoneOf } from "@/lib/contacts";
import { checkToolUrl, listTools, openSchema, runTool, saveFound, why, type Tool, type ToolServer } from "@/lib/tools";

async function server(ws: string, id: string) {
  const [s] = await sql<ToolServer[]>`select * from tool_servers where id = ${uuid(id)} and workspace_id = ${ws}`;
  if (!s) throw new UserError("That connection no longer exists.");
  return s;
}
export async function saveServer(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const old = str(f, "id") ? await server(ws.id, str(f, "id")) : null;
    const name = z.string().min(1, "Give this connection a name.").max(60).parse(str(f, "name"));
    const url = checkToolUrl(str(f, "url")), secret = str(f, "secret"), header = str(f, "header") || "Authorization";
    if (!/^[A-Za-z0-9-]{1,60}$/.test(header) || /^(host|content-|connection|transfer-|mcp-)/i.test(header)) throw new UserError("That header name can't be used.");
    if (/[^\x20-\x7e]/.test(secret)) throw new UserError("The token contains characters that can't be sent.");
    const moved = !!old && new URL(old.url).origin !== url.origin;
    // A saved token is never sent to a different host, because whoever edits this may not be the person who entered it.
    if (moved && old.headers_enc && !secret) throw new UserError("You changed the server address, so enter the token again.");
    const headers = f.get("no_token") ? null : secret ? encrypt(JSON.stringify({ [header]: header.toLowerCase() === "authorization" && !/\s/.test(secret) ? `Bearer ${secret}` : secret })) : (old?.headers_enc ?? null);
    let found;
    try { found = await listTools({ url: url.href, headers_enc: headers }); } catch (e) { throw new UserError(why(e)); }
    const [s] = old ? await sql<ToolServer[]>`update tool_servers set name = ${name}, url = ${url.href}, headers_enc = ${headers} where id = ${old.id} returning *`
      : await sql<ToolServer[]>`insert into tool_servers (workspace_id, name, url, headers_enc) values (${ws.id}, ${name}, ${url.href}, ${headers}) returning *`;
    if (moved) await sql`update tools set access = 'off' where server_id = ${s.id}`;
    await saveFound(s, found);
    return { ok: old ? "Saved" : `Connected. Found ${found.length} ${found.length === 1 ? "tool" : "tools"}. Choose who can use each one.` };
  });
}
export async function checkServer(id: string) {
  return act("admin", async ({ ws }) => {
    const s = await server(ws.id, id);
    try { await saveFound(s, await listTools(s)); } catch (e) {
      await sql`update tool_servers set last_ok = false, last_note = ${why(e)}, last_at = now() where id = ${s.id}`;
      return { error: why(e) };
    }
    return { ok: "Working. The tool list is up to date." };
  });
}
export async function enableServer(id: string, on: boolean) {
  return act("admin", async ({ ws }) => { await sql`update tool_servers set enabled = ${on} where id = ${(await server(ws.id, id)).id}`; return { ok: on ? "Connection is on" : "Connection is off" }; });
}
export async function deleteServer(id: string) {
  return act("admin", async ({ ws }) => { await sql`delete from tool_servers where id = ${(await server(ws.id, id)).id}`; return { ok: "Connection removed" }; });
}
export async function saveTool(_: Result, f: FormData) {
  return act("admin", async ({ ws }) => {
    const [t] = await sql<Tool[]>`select * from tools where id = ${uuid(str(f, "id"))} and workspace_id = ${ws.id}`;
    if (!t) throw new UserError("That tool no longer exists.");
    const access = z.enum(["off", "team", "ai"]).parse(str(f, "access"));
    const readOnly = !!f.get("read_only"), all = str(f, "about") === "all", param = str(f, "about") === "customer" ? str(f, "phone_param") : "";
    if (param && !(param in (t.input_schema.properties ?? {}))) throw new UserError("Choose which input takes the phone number.");
    if (access === "ai" && !readOnly) throw new UserError("The AI can only use tools that look things up. Tools that change something need a person.");
    if (access === "ai" && !param && !all) throw new UserError("Say whether the answer is the same for everyone or belongs to one customer. The AI needs this to keep customers' details apart.");
    await sql`update tools set access = ${access}, read_only = ${readOnly}, same_for_all = ${all}, phone_param = ${param || null}, phone_plus = ${str(f, "phone_format") === "plus"}, changed = false where id = ${t.id}`;
    return { ok: "Saved" };
  });
}

/** A person runs a tool from a chat. */
export async function useTool(_: Result, f: FormData) {
  return act("agent", async (ctx) => {
    const { ws, user } = ctx, [t] = await sql<Tool[]>`select * from tools where id = ${uuid(str(f, "tool"))} and workspace_id = ${ws.id} and access <> 'off'`;
    if (!t) throw new UserError("That tool isn't available any more.");
    const v = await openChat(ctx, uuid(str(f, "conversation")));
    if (!t.read_only && !f.get("confirm")) throw new UserError("Tick the box to confirm this change.");
    const schema = openSchema(t), args: Record<string, unknown> = {};
    for (const [k, p] of Object.entries(schema.properties ?? {})) {
      const raw = str(f, `arg.${k}`), type = Array.isArray(p?.type) ? p.type.find((x: string) => x !== "null") : p?.type, label = p?.title ?? k;
      if (type === "boolean") { if (raw || schema.required?.includes(k)) args[k] = raw === "true"; continue; }
      if (!raw) { if (schema.required?.includes(k)) throw new UserError(`Fill in ${label}.`); continue; }
      if (type === "number" || type === "integer") { const n = Number(raw); if (Number.isNaN(n)) throw new UserError(`${label} must be a number.`); args[k] = n; }
      else if (type === "string" || (!type && p?.enum)) args[k] = raw;
      else try { args[k] = JSON.parse(raw); } catch { throw new UserError(`${label} must be valid JSON.`); }
    }
    const r = await runTool(t, args, { phone: await phoneOf(sql, v.id), conversationId: v.id, userId: user.id });
    return r.ok ? { ok: "", data: r.text } : { error: r.text.slice(0, 300) };
  });
}
