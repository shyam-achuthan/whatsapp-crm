import { requireModule } from "@/lib/auth";
import { brainName, engineOf, modelFor } from "@/lib/brains";
import { modelOf, PROVIDERS, tierOf, topOf } from "@/lib/models";
import { guardsFor, READY } from "@/lib/guards";
import { sql } from "@/lib/db";
import { AiView, type Count, type Run } from "./view";
export const metadata = { title: "AI replies" };
export default async function Ai() {
  const { ws } = await requireModule("ai", "admin");
  const faqs = await sql<{ id: string; question: string; answer: string }[]>`select id, question, answer from faqs where workspace_id = ${ws.id} order by created_at, id`;
  const guards = await guardsFor(sql, ws.id);
  const week = sql`r.workspace_id = ${ws.id} and r.action in ('reply','handoff') and r.conversation_id is not null and r.created_at > now() - interval '7 days'`;
  // What the customer had written since the last answer, and what went back.
  const runs = await sql<Run[]>`select r.id, r.action, r.reason, r.created_at, r.conversation_id, a.seq, c.name, c.username, c.wa_id, m.body as answer, m.status,
      (select string_agg(body, E'\n' order by seq) from messages q where q.conversation_id = r.conversation_id and q.direction = 'in' and q.body <> '' and q.seq <= a.seq and q.seq > coalesce((select max(seq) from messages o where o.conversation_id = r.conversation_id and o.direction = 'out' and o.seq < a.seq), 0)) as question
    from ai_runs r join conversations v on v.id = r.conversation_id join contacts c on c.id = v.contact_id left join messages a on a.id = r.asked_id left join messages m on m.id = r.message_id where ${week} and r.verdict is null order by r.id desc limit 20`;
  const model = modelOf(ws.ai_provider, modelFor(ws));
  const [count] = await sql<Count[]>`select count(*) filter (where action = 'reply')::int as replies, count(*) filter (where action = 'handoff')::int as handed, count(*) filter (where verdict is null)::int as left, count(*) filter (where verdict = 'fixed')::int as fixed from ai_runs r where ${week}`;
  return <AiView guards={guards} ready={Object.entries(READY).filter(([, g]) => !guards.some((x) => x.name === g.name)).map(([key, g]) => ({ key, name: g.name }))} faqs={faqs} runs={runs} count={count} ws={{ ai_enabled: ws.ai_enabled, ai_instructions: ws.ai_instructions, handoff_message: ws.handoff_message }} engine={engineOf(ws)} brain={{ provider: PROVIDERS[ws.ai_provider].name, model: brainName({ provider: ws.ai_provider, model: modelFor(ws) }), score: model?.score ?? null, tier: model ? tierOf(model) : null, top: topOf(ws.ai_provider).name }} />;
}
