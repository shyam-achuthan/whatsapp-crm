import { ArrowRight, Check } from "lucide-react";
import Link from "@/components/link";
import { money, Page } from "@/components/bits";
import { can, requireCtx } from "@/lib/auth";
import { stuckBy } from "@/lib/quiet";
import { weeks } from "@/lib/week";
import { slowly, sql } from "@/lib/db";
import { checklist, clients, problems } from "@/lib/agency";
import { MessageChart } from "./chart";
import { MyDesk, pct, secs } from "./mine";
import { Monday } from "./monday";
export const metadata = { title: "Dashboard" };
export default async function Dashboard() {
  const ctx = await requireCtx(), { ws, user, role } = ctx;
  const mine = <MyDesk ctx={ctx} />;
  if (!can(role, "admin")) return <Page title={`Hello, ${user.name.split(" ")[0]}`}>{mine}</Page>;
  const [[s], [r], stages, days, [use], [beat]] = await Promise.all([
    sql`with active as (select v.id, exists(select 1 from messages m where m.conversation_id = v.id and m.sender = 'agent' and m.direction = 'out' and m.created_at > now() - interval '30 days') or v.needs_human as human,
          exists(select 1 from messages m where m.conversation_id = v.id and m.sender in ('ai','bot') and m.direction = 'out' and m.created_at > now() - interval '30 days') as auto
        from conversations v where v.workspace_id = ${ws.id} and v.last_inbound_at > now() - interval '30 days')
      select (select count(*)::int from conversations where workspace_id = ${ws.id} and status = 'open') as open, (select count(*)::int from conversations where workspace_id = ${ws.id} and status = 'open' and (needs_human or (waiting_since is not null and (not ai_on or not ${ws.ai_enabled})))) as waiting,
        count(*)::int as active, count(*) filter (where auto and not human)::int as auto from active`,
    slowly(`median:${ws.id}`, () => sql`select percentile_cont(0.5) within group (order by extract(epoch from o.at - i.at)) as median from (select conversation_id, min(created_at) as at from messages where workspace_id = ${ws.id} and direction = 'in' group by 1) i
      join lateral (select min(created_at) as at from messages where conversation_id = i.conversation_id and direction = 'out' and sender in ('agent','ai') and created_at >= i.at) o on o.at is not null where i.at > now() - interval '30 days'`),
    sql`select s.name, s.kind, count(d.id)::int as n, coalesce(sum(d.value), 0) as value from stages s left join deals d on d.stage_id = s.id where s.workspace_id = ${ws.id} group by s.id order by s.position`,
    sql<{ day: string; received: number; sent: number }[]>`select to_char(g, 'YYYY-MM-DD') as day, count(m.id) filter (where m.direction = 'in')::int as received, count(m.id) filter (where m.direction = 'out' and m.status not in ('failed','canceled'))::int as sent
      from generate_series(date_trunc('day', now() at time zone ${ws.timezone}) - interval '13 days', date_trunc('day', now() at time zone ${ws.timezone}), interval '1 day') g
      left join messages m on m.workspace_id = ${ws.id} and m.created_at >= g at time zone ${ws.timezone} and m.created_at < (g + interval '1 day') at time zone ${ws.timezone} group by g order by g`,
    sql`select (select count(*)::int from messages where workspace_id = ${ws.id} and billable and created_at > now() - interval '30 days') as billable, (select coalesce(sum(input_tokens), 0)::float8 from ai_runs where workspace_id = ${ws.id} and created_at > now() - interval '30 days') as tin, (select coalesce(sum(output_tokens), 0)::float8 from ai_runs where workspace_id = ${ws.id} and created_at > now() - interval '30 days') as tout`,
    sql`select extract(epoch from now() - at)::int as age from worker_heartbeat`,
  ]);
  const [[client], wk] = await Promise.all([clients(sql, ws.id), slowly(`week:${ws.id}`, async () => [await weeks(sql, ws.id, ws.timezone), ws.hidden.includes("pipeline") ? [] : [...(await stuckBy(sql, ws.id, ws.timezone))]] as const)]), now = problems(client), steps = checklist(client), left = steps.filter((x) => !x.done);
  const won = stages.filter((x) => x.kind === "won").reduce((a, x) => a + x.n, 0), all = stages.reduce((a, x) => a + x.n, 0);
  const time = secs(r?.median ?? null);
  return (
    <Page title="Dashboard" intro="Last 30 days, unless it says otherwise.">
      {(!beat || beat.age > 60) && <p role="alert" className="mb-6 rounded-xl bg-bad px-4 py-3 font-semibold text-white">The background worker isn&apos;t running, so messages are not being processed. Start it with docker compose up -d worker.</p>}
      {left.length > 0 && <section className="mb-8 rounded-xl border border-line bg-card p-5"><div className="mb-3 flex items-baseline justify-between gap-4"><h2>{ws.wa_mode === "cloud" ? "Finish setting up" : "You're practising. Go live when you're ready"}</h2><span className="hint shrink-0 tabular-nums">{steps.length - left.length} of {steps.length} done</span></div>
        <ol className="grid gap-x-8 sm:grid-cols-2">{steps.map((x) => <li key={x.label} className="border-t border-line">{x.done ? <span className="flex min-h-11 items-center gap-3 py-2 text-muted"><Check size={18} className="shrink-0 text-good" aria-hidden /><span className="line-through decoration-line">{x.label}</span><span className="sr-only">done</span></span> : <Link href={x.to} className="flex min-h-11 items-center gap-3 py-2 font-medium hover:bg-sand/60"><span className="size-[18px] shrink-0 rounded-full border-2 border-[#a08e76]" aria-hidden />{x.label}<ArrowRight size={16} className="ml-auto shrink-0 text-muted" aria-hidden /></Link>}</li>)}</ol></section>}
      <div className="flex flex-col"><Monday week={wk[0]} stuck={wk[1]} now={now} currency={ws.currency} hidden={ws.hidden} />
      <dl className="mb-6 grid shrink-0 grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-4">
        {([["Waiting for a person", String(s.waiting), `${s.open} open chats now`, "/inbox?f=waiting"], ["Median first response", time, "From first message to first reply", ""], ["Handled without a person", pct(s.auto, s.active), `${s.auto} of ${s.active} chats`, ""], ["Enquiries won", pct(won, all), `${won} of ${all} deals, all time`, "/pipeline"]]).map(([k, v, d, h]) => <div key={k} className="bg-card p-4"><dt className="font-medium text-muted">{h ? <Link href={h} className="underline decoration-line underline-offset-3 hover:decoration-ink">{k}</Link> : k}</dt><dd className="mt-1 text-2xl font-bold tracking-tight">{v}</dd><dd className="hint">{d}</dd></div>)}
      </dl>
      {/* On a phone the people waiting come first. */}
      <div className="mb-8 max-md:order-first">{mine}</div></div>
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <section className="card"><h2 className="mb-3">Messages per day, last 14 days</h2><MessageChart days={days.map((d) => ({ ...d }))} /></section>
        <div className="flex flex-col gap-6"><section className="card"><h2 className="mb-2">Pipeline <span className="font-normal text-muted">all time</span></h2><table className="table"><thead><tr><th>Stage</th><th className="text-right!">Deals</th><th className="text-right!">Value</th></tr></thead><tbody className="tabular-nums">{stages.map((x) => <tr key={x.name}><td>{x.name}</td><td className="text-right">{x.n}</td><td className="text-right">{money(x.value, ws.currency)}</td></tr>)}</tbody></table></section>
          <section className="card"><h2 className="mb-2">Paid usage</h2><dl className="grid grid-cols-[1fr_auto] gap-y-1 tabular-nums"><dt>Billable WhatsApp messages</dt><dd>{use.billable.toLocaleString("en")}</dd><dt>AI tokens read</dt><dd>{use.tin.toLocaleString("en")}</dd><dt>AI tokens written</dt><dd>{use.tout.toLocaleString("en")}</dd></dl><p className="hint mt-2">Meta and your AI provider bill these directly.</p></section></div>
      </div>
    </Page>
  );
}
