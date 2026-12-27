import { money } from "@/components/bits";
import type { Report } from "@/lib/report";
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
const time = (s: number | null) => (s === null ? "No data" : s < 60 ? `${Math.round(s)} sec` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} hr`);
/** Plain comparison with last month. Says nothing when there was nothing to compare with. */
function change(now: number | null, was: number | null, unit = "") { if (now === null || !was) return "No earlier month to compare"; const d = Math.round(now - was); return d === 0 ? "Same as the month before" : `${Math.abs(d).toLocaleString("en")}${unit} ${d > 0 ? "more" : "fewer"} than the month before`; }
export function ReportView({ r, note, currency }: { r: Report; note?: string; currency: string }) {
  const n = r.now, b = r.before, rate = pct(n.in_time, n.answered), was = pct(b.in_time, b.answered);
  const rows: [string, string, string][] = [
    ["Customers who wrote in", n.customers.toLocaleString("en"), `${n.fresh} were new. ${change(n.customers, b.customers)}`],
    ["Answered within target", rate === null ? "No data" : `${rate}%`, rate !== null && was !== null ? (rate === was ? "Same as the month before" : `${was}% the month before`) : `${n.in_time} of ${n.answered} replies`],
    ["Typical reply time", time(n.median), b.median === null ? "During working time" : `${time(b.median)} the month before`],
    ["Deals won", n.won.toLocaleString("en"), change(n.won, b.won)],
    ["Value won", money(n.value, currency), b.won ? `${money(b.value, currency)} the month before` : "Total of deals marked won"],
    ["Answered by AI", n.answered ? `${pct(n.ai, n.answered)}%` : "No data", `${n.ai} of ${n.answered} replies`],
  ];
  return <div className="flex flex-col gap-8">
    {note && <section className="max-w-[65ch]"><h2 className="mb-2">Summary</h2><p className="whitespace-pre-wrap">{note}</p></section>}
    <dl className="grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">{rows.map(([k, v, d]) => <div key={k} className="bg-card p-5"><dt className="font-medium text-muted">{k}</dt><dd className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{v}</dd><dd className="hint mt-1">{d}</dd></div>)}</dl>
    <div className="grid items-start gap-8 md:grid-cols-2">
      <section><h2 className="mb-2">Who did the work</h2>{r.people.length ? <table className="table"><thead><tr><th>Name</th><th className="text-right!">Customers answered</th><th className="text-right!">Deals won</th></tr></thead><tbody className="tabular-nums">{r.people.map((p) => <tr key={p.name}><td>{p.name}</td><td className="text-right">{p.answered}</td><td className="text-right">{p.won}</td></tr>)}</tbody></table> : <p className="text-muted">No replies from the team this month.</p>}{n.covered > 0 && <p className="hint mt-3">{n.covered} {n.covered === 1 ? "customer was" : "customers were"} answered by a colleague while their usual contact was away or busy.</p>}</section>
      <section><h2 className="mb-2">Why deals were lost</h2>{r.reasons.length ? <table className="table"><thead><tr><th>Reason</th><th className="text-right!">Deals</th></tr></thead><tbody className="tabular-nums">{r.reasons.map((x) => <tr key={x.reason}><td>{x.reason}</td><td className="text-right">{x.n}</td></tr>)}</tbody></table> : <p className="text-muted">No deals were marked lost.</p>}</section>
    </div>
  </div>;
}
