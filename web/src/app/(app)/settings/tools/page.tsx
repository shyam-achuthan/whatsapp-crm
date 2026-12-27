import { engineOf } from "@/lib/brains";
import { requireCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import type { Tool } from "@/lib/tools";
import { Tools, type Call, type Server } from "./view";
export const metadata = { title: "Tools" };
export default async function P() {
  const { ws } = await requireCtx("admin");
  const servers = await sql<Server[]>`select id, name, url, enabled, last_ok, last_note, headers_enc is not null as has_token from tool_servers where workspace_id = ${ws.id} order by name`;
  const tools = await sql<Tool[]>`select * from tools where workspace_id = ${ws.id} order by title`;
  const calls = await sql<Call[]>`select c.id, c.tool, c.ok, c.error, c.ms, c.at, c.conversation_id, u.name as person from tool_calls c left join users u on u.id = c.user_id where c.workspace_id = ${ws.id} order by c.id desc limit 15`;
  return <Tools servers={servers} tools={tools} calls={calls} ai={engineOf(ws) !== "none"} />;
}
