import { ArrowRight, Check } from "lucide-react";
import Link from "@/components/link";
import { money } from "@/components/bits";
import type { weeks, Week } from "@/lib/week";
import type { StuckBy } from "@/lib/quiet";
import { pct } from "./mine";

const day = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const LIST: Record<string, string> = { "Answered in time": "replies", "Deals won": "won", "Money received": "received" };
/** What an owner opens the app for: is anything wrong now, and was last week better than the one before? */
export function Monday({ week, stuck, now, currency, hidden }: { week: Awaited<ReturnType<typeof weeks>>; stuck: StuckBy[]; now: { text: string; to: string }[]; currency: string; hidden: string[] }) {
  const { now: a, before: b } = week, sales = !hidden.includes("pipeline"), quiet = [a, b].every((w) => !w.customers && !w.answered && !w.won && !w.received);
  const rows: [string, (w: Week) => number, (n: number, w: Week) => string][] = [
    ["Customers who wrote", (w) => w.customers, (n) => n.toLocaleString("en")],
    ["Answered in time", (w) => (w.answered ? Math.round((w.in_time / w.answered) * 100) : 0), (_, w) => pct(w.in_time, w.answered)],
    ...(sales ? [["Deals won", (w: Week) => w.won, (n: number, w: Week) => (n ? `${n} for ${money(w.value, currency)}` : "0")], ["Money received", (w: Week) => w.received, (n: number) => money(n, currency)]] as [string, (w: Week) => number, (n: number, w: Week) => string][] : []),
  ];
  const n = stuck.reduce((x, s) => x + s.n, 0), top = stuck.slice(0, 3), rest = n - top.reduce((x, s) => x + s.n, 0);
  return <section className="mb-8 grid items-start gap-x-12 gap-y-6 lg:grid-cols-[2fr_3fr]">
    <div><h2 className="mb-2">Needs you now</h2>{now.length ? <ul className="border-b border-line">{now.map((p) => <li key={p.text} className="border-t border-line">{p.to ? <Link href={p.to} className="flex min-h-12 items-center gap-3 rounded-lg py-2 font-medium text-bad transition-colors hover:bg-sand/60">{p.text}<ArrowRight size={16} className="ml-auto shrink-0" aria-hidden /></Link> : <p className="flex min-h-12 items-center py-2 font-medium">{p.text}</p>}</li>)}</ul>
      : <p className="flex min-h-12 items-center gap-2 border-y border-line py-3 text-muted"><Check size={18} className="shrink-0 text-good" aria-hidden />Nothing. Every number works and nobody is waiting too long.</p>}
      {n > 0 && <div><Link href="/pipeline/quiet" className="flex min-h-12 items-center gap-3 rounded-lg py-2 font-medium transition-colors hover:bg-sand/60">{n === 1 ? "1 open deal needs" : `${n} open deals need`} a next step, worth {money(stuck.reduce((x, s) => x + s.value, 0), currency)}<ArrowRight size={16} className="ml-auto shrink-0" aria-hidden /></Link>
        <ul className="flex flex-wrap -mt-1 gap-x-5 border-b border-line pb-1 tabular-nums">{top.map((s) => <li key={s.id ?? "none"}><Link className="link inline-flex min-h-10 items-center" href={`/pipeline/quiet?who=${s.id ?? "none"}`}>{s.name} {s.n}</Link></li>)}{rest > 0 && <li className="hint self-center">{rest} more</li>}</ul></div>}</div>
    <div><h2 className="mb-2">Last week <span className="font-normal text-muted">{day(week.from)} to {day(week.to)}</span></h2>{quiet ? <p className="flex min-h-12 items-center border-y border-line py-3 text-muted">Nothing happened in the last two full weeks. Your first comparison appears here on a Monday.</p> : <table className="table border-t border-line"><thead className="sr-only"><tr><th>Result</th><th>Last week</th><th>The week before</th></tr></thead><tbody className="tabular-nums">{rows.map(([label, of, say]) => { const x = of(a), y = of(b); return <tr key={label}><td>{LIST[label] && x > 0 ? <a className="link" href={`/api/figures/${LIST[label]}?from=${week.from}&to=${week.to}`} title="Download the list behind this figure">{label}</a> : label}</td><td className="text-right text-lg font-semibold">{say(x, a)}</td><td className="w-2/5 text-right text-muted">{label === "Answered in time" && (!a.answered || !b.answered) ? `Week before: ${say(y, b).toLowerCase()}` : x === y ? "Same as the week before" : <><span className={x > y ? "text-good" : "text-ink"}>{x > y ? "Up" : "Down"}</span> from {say(y, b)}</>}</td></tr>; })}</tbody></table>}{sales && week.wins.length > 0 && <p className="mt-3"><span className="text-muted">Won by</span> {week.wins.map((w) => `${w.name} ${w.n}`).join(", ")}</p>}</div>
  </section>;
}
