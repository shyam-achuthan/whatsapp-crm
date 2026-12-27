"use client";
import { useState } from "react";
import { moveOn } from "@/app/actions/deals";
import Link from "@/components/link";
import { contactName, money } from "@/components/bits";
import { Form } from "@/components/ui";

export interface Stuck { id: string; title: string; value: string; owner_id: string | null; owner: string; stage: string; due: string | null; late: number | null; note: string; quiet: number; name: string; username: string | null; wa_id: string | null }
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
export function Quiet({ rows, more, people, currency }: { rows: Stuck[]; more: boolean; people: { id: string; name: string }[]; currency: string }) {
  const [pick, setPick] = useState<Set<string>>(new Set()), live = rows.filter((r) => pick.has(r.id));
  const flip = (ids: string[], on: boolean) => setPick((s) => { const n = new Set(s); for (const i of ids) if (on) n.add(i); else n.delete(i); return n; });
  const owners = [...new Map(rows.map((r) => [r.owner_id ?? "", r.owner]))], today = new Date().toLocaleDateString("en-CA");
  return <div className={live.length ? "pb-44 md:pb-28" : ""}>
    {owners.map(([id, name]) => { const own = rows.filter((r) => (r.owner_id ?? "") === id), all = own.every((r) => pick.has(r.id));
      return <section key={id} className="mb-8"><div className="flex items-end justify-between gap-4 pb-2"><h2>{name} <span className="font-normal text-muted tabular-nums">{own.length}, {money(own.reduce((a, r) => a + Number(r.value), 0), currency)}</span></h2><button type="button" className="link min-h-10" onClick={() => flip(own.map((r) => r.id), !all)}>{all ? "Choose none" : "Choose all"}</button></div>
        <ul className="border-b border-line">{own.map((r) => <li key={r.id} className={`flex items-center gap-3 border-t border-line transition-colors ${pick.has(r.id) ? "bg-sand" : ""}`}>
          <label className="grid size-11 shrink-0 cursor-pointer place-items-center"><input type="checkbox" className="size-5" checked={pick.has(r.id)} onChange={(e) => flip([r.id], e.target.checked)} aria-label={`Choose ${r.title}`} /></label>
          <Link href={`/pipeline?d=${r.id}`} className="grid min-w-0 flex-1 items-center gap-x-6 py-2.5 md:grid-cols-[2fr_1fr_1fr_6rem]"><span className="min-w-0"><strong className="block truncate">{r.title}</strong>{contactName(r) !== r.title && <span className="hint block truncate">{contactName(r)}</span>}</span>
            <span className="text-muted">{r.stage}</span><span className={r.late && r.late > 0 ? "font-medium text-bad" : ""}>{r.late && r.late > 0 ? `Follow-up ${days(r.late)} late` : `Quiet for ${days(r.quiet)}`}{r.note && <span className="hint block truncate font-normal">{r.note}</span>}</span><span className="tabular-nums md:text-right">{money(r.value, currency)}</span></Link></li>)}</ul></section>; })}
    {more && <p className="hint">These are the first 200. Deal with some to see the rest.</p>}
    {live.length > 0 && <div className="arrive fixed inset-x-0 bottom-[var(--bar)] z-20 border-t border-line bg-card px-4 py-3 shadow-lg md:left-56"><Form action={moveOn} submit={`Update ${live.length}`} onDone={() => setPick(new Set())} className="mx-auto flex max-w-5xl flex-wrap items-end gap-3">
      {live.map((r) => <input key={r.id} type="hidden" name="deal" value={r.id} />)}
      <label className="field"><span>Follow up on</span><input className="input w-44!" type="date" name="on" min={today} /></label>
      {people.length > 0 && <label className="field"><span>Give to</span><select className="input w-44!" name="to" defaultValue=""><option value="">Keep the owner</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}</Form></div>}
  </div>;
}
