import Link from "@/components/link";
import { notFound } from "next/navigation";
import { contactName, money, Page } from "@/components/bits";
import { LocalTime } from "@/components/ui";
import { requireModule } from "@/lib/auth";
import { repliers, results, retryable } from "@/lib/broadcasts";
import { sql } from "@/lib/db";
import { describe } from "../describe";
import { Controls } from "../view";
export const metadata = { title: "One broadcast" };
export default async function One({ params }: { params: Promise<{ id: string }> }) {
  const { ws } = await requireModule("broadcasts", "admin"), { id } = await params;
  const [b] = /^[0-9a-f-]{36}$/.test(id) ? await sql`select b.*, t.name as template, t.body from broadcasts b join templates t on t.id = b.template_id where b.id = ${id} and b.workspace_id = ${ws.id}` : [];
  if (!b) notFound();
  const [r, people, again] = await Promise.all([results(sql, id), repliers(sql, id), retryable(sql, id)]), pct = (n: number) => (r.reached ? `${((n / r.reached) * 100).toFixed(n && n / r.reached < 0.1 ? 1 : 0)}% of people reached` : "");
  const waiting = people.filter((p) => p.waiting).length;
  const tiles: [string, string, string][] = [["Reached", r.reached.toLocaleString("en"), ""], ["Replied within 3 days", r.replied.toLocaleString("en"), pct(r.replied)], ["Deals won within 14 days", r.won.toLocaleString("en"), r.won ? money(r.value, ws.currency) : ""], ["Opted out", r.left.toLocaleString("en"), pct(r.left)]];
  return <Page title={b.name} intro={<><Link className="link" href="/broadcasts">All broadcasts</Link><span className="block">{describe({ ...b.filter, tags: b.audience_tags })}. <LocalTime at={b.scheduled_at} mode="full" /></span></>} actions={<Controls id={id} status={b.status} failed={again.length} holding={b.holding !== null} />}>
    {b.problem && <p className="mb-6 rounded-xl bg-[#fbe9e5] px-4 py-3 text-bad"><strong>Stopped.</strong> {b.problem}</p>}
    {b.holding !== null && b.status === "scheduled" ? <p className="mb-6 rounded-xl bg-sand px-4 py-3"><strong>Waiting for your team.</strong> {b.holding} {b.holding === 1 ? "customer was" : "customers were"} late at the last check. The rest goes out once {b.hold_late ? `${b.hold_late} or fewer are late` : "nobody is late"}.</p> : b.resume_at && <p className="mb-6 rounded-xl bg-sand px-4 py-3">Nobody gets a broadcast at night on their own clock. The next ones go out <LocalTime at={b.resume_at} mode="full" />.</p>}
    <dl className="mb-3 grid grid-cols-2 gap-x-8 border-y border-line lg:grid-cols-4">{tiles.map(([l, v, d]) => <div key={l} className="py-5"><dt className="text-muted">{l}</dt><dd className="text-3xl font-semibold tracking-tight tabular-nums">{v}</dd><dd className="hint min-h-5">{d}</dd></div>)}</dl>
    <p className="hint mb-10 max-w-[70ch]">Replies and sales count for the last broadcast a customer got before them, on whichever number. Some of these sales may have happened without it.</p>
    <div className="grid items-start gap-10 lg:grid-cols-[3fr_2fr]">
      <section><h2 className="mb-2">Who replied{waiting > 0 && <span className="tag ml-2 text-bad">{waiting} waiting for an answer</span>}</h2>{r.replied > people.length && <p className="hint mb-2">Showing the {people.length} that matter most: waiting first, then newest.</p>}{people.length ? <ul className="border-b border-line">{people.map((p) => <li key={p.conversation_id} className="border-t border-line"><Link href={`/inbox?c=${p.conversation_id}`} className="flex items-baseline justify-between gap-4 rounded-lg py-2.5 transition-colors hover:bg-sand/60"><span className="min-w-0"><strong>{contactName(p as any)}</strong><span className="block truncate text-muted">{p.body || `[${p.kind}]`}</span></span><span className="hint shrink-0"><LocalTime at={p.at} /></span></Link></li>)}</ul> : <p className="border-y border-line py-8 text-center text-muted">No replies yet.</p>}</section>
      <section><h2 className="mb-2">Message</h2><div className="rounded-xl bg-sand p-4"><p className="ml-6 rounded-xl bg-brand px-3.5 py-2 whitespace-pre-wrap text-onbrand">{b.file_name && <span className="mb-1 block font-semibold break-words">{b.file_name}</span>}{b.body}</p></div><p className="hint mt-2">Template: {b.template}</p></section>
    </div>
  </Page>;
}
