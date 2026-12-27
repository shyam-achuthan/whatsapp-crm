import { requireModule } from "@/lib/auth";
import { AI_MODEL, engineOf, modelFor } from "@/lib/brains";
import { sql } from "@/lib/db";
import { Choose } from "./view";
export const metadata = { title: "Choose your AI" };
export default async function Model() {
  const { ws, user } = await requireModule("ai", "admin");
  // Costs are worked out from this brand's own answers once there are enough of them.
  const [u] = await sql<{ n: number; read: number; written: number }[]>`select count(*)::int as n, coalesce(avg(input_tokens), 0)::float8 as read, coalesce(avg(output_tokens), 0)::float8 as written from ai_runs where workspace_id = ${ws.id} and action in ('reply','handoff') and output_tokens > 0 and created_at > now() - interval '30 days'`;
  const mine = u.n >= 20;
  return <Choose now={{ provider: ws.ai_provider, model: modelFor(ws), engine: engineOf(ws) }} shared={process.env.ANTHROPIC_API_KEY ? AI_MODEL() : null} staff={user.is_agency_admin} use={mine ? { read: u.read, written: u.written, mine } : { read: 3000, written: 300, mine }} />;
}
