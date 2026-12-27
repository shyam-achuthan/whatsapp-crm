"use client";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "@/components/link";
import { publishReports } from "@/app/actions/agency";
import { money } from "@/components/bits";
import { Form, LocalTime } from "@/components/ui";
import type { Report } from "@/lib/report";

export interface Row { id: string; name: string; currency: string; now: Report["now"]; before: Report["now"]; note: string; shared: Date | null; over: boolean }
const rate = (n: Report["now"]) => (n.answered ? Math.round((n.in_time / n.answered) * 100) : null);
const prior = (b: string | number | null) => (b === null ? "" : `${b} the month before`);

export function ReportList({ month, rows }: { month: string; rows: Row[] }) {
  // Someone who wrote in means there is something to report. A report already shared isn't sent twice by accident.
  const [on, setOn] = useState<Set<string>>(() => new Set(rows.filter((r) => r.over && !r.shared && r.now.customers > 0).map((r) => r.id)));
  const [notes, setNotes] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.id, r.note])));
  const at = (id: string) => `report:${month}:${id}`;
  useEffect(() => { try { const kept = rows.flatMap((r) => { const x = localStorage.getItem(`report:${month}:${r.id}`); return x === null ? [] : [[r.id, x]]; }); if (kept.length) setNotes((n) => ({ ...n, ...Object.fromEntries(kept) })); } catch { /* Private windows may refuse. */ } }, [month, rows]);
  const write = (id: string, v: string) => { setNotes((n) => ({ ...n, [id]: v })); try { localStorage.setItem(at(id), v); } catch { /* Same. */ } };
  const flip = (id: string, yes: boolean) => setOn((s) => { const n = new Set(s); if (yes) n.add(id); else n.delete(id); return n; });
  const done = () => { for (const id of on) try { localStorage.removeItem(at(id)); } catch { /* Same. */ } setOn(new Set()); };
  const any = rows.some((r) => r.over);
  return <Form action={publishReports} submit={!any ? null : on.size ? `Share ${on.size} ${on.size === 1 ? "report" : "reports"}` : "Share reports"} onDone={done} className="flex flex-col [&>div:last-child]:sticky [&>div:last-child]:bottom-16 md:[&>div:last-child]:bottom-0 [&>div:last-child]:bg-paper/95 [&>div:last-child]:py-4 [&>div:last-child]:backdrop-blur"
    footer={<p className="hint">Only each brand&apos;s own admins can open theirs. Notes you haven&apos;t shared stay in this browser.</p>}>
    <input type="hidden" name="month" value={month} />
    <ul className="border-b border-line">{rows.map((r) => { const now = rate(r.now), then = rate(r.before); return <li key={r.id} className="grid gap-x-10 gap-y-4 border-t border-line py-6 lg:grid-cols-[1fr_minmax(0,26rem)]">
      <div className="min-w-0"><div className="flex flex-wrap items-center justify-between gap-3"><label className="flex min-h-11 min-w-0 items-center gap-3 text-lg font-semibold"><input type="checkbox" name="id" value={r.id} disabled={!r.over} checked={on.has(r.id)} onChange={(e) => flip(r.id, e.target.checked)} /><span className="truncate">{r.name}</span></label>
        <span className="hint flex items-center gap-1.5">{!r.over ? "Can be shared once the month is over" : r.shared ? <><Check size={16} aria-hidden className="text-good" />Shared <LocalTime at={r.shared} mode="full" /></> : "Not shared"}</span></div>
        {r.now.customers || r.now.answered || r.now.won ? <dl className="mt-3 grid grid-cols-3 gap-4">{([["Customers", r.now.customers.toLocaleString("en"), r.before.customers ? prior(r.before.customers.toLocaleString("en")) : ""], ["In time", now === null ? "No data" : `${now}%`, then === null ? "" : prior(`${then}%`)], ["Won", r.now.won.toLocaleString("en"), r.now.won ? money(r.now.value, r.currency) : r.before.won ? prior(r.before.won) : ""]] as const).map(([k, v, d]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="text-2xl font-semibold tracking-tight tabular-nums">{v}</dd><dd className="hint tabular-nums">{d}</dd></div>)}</dl> : <p className="mt-3 text-muted">No customers wrote in.</p>}
        <Link className="link mt-3 inline-flex min-h-10 items-center" href={`/company/${r.id}/report?m=${month}`}>See the full report</Link></div>
      <label className="field"><span>Your note to {r.name}</span><textarea className="input" name={`note.${r.id}`} rows={4} maxLength={4000} value={notes[r.id] ?? ""} onChange={(e) => write(r.id, e.target.value)} placeholder="What went well, and what you'll do next month" /></label>
    </li>; })}</ul>
  </Form>;
}
