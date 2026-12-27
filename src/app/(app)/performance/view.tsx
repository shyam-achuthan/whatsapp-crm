"use client";
import { useState } from "react";
import { saveTargets } from "@/app/actions/deals";
import { Form, ModalButton } from "@/components/ui";

export function Targets({ people, currency }: { people: { id: string; name: string; target: number | null }[]; currency: string }) {
  return <ModalButton title="Monthly targets" label={people.some((p) => p.target) ? "Change targets" : "Set targets"}>{(close) => <Form action={saveTargets} submit="Save targets" onDone={close}><p className="text-muted">What each person aims to win in a month, in {currency}. Leave it empty for no target. Everyone sees their own on their dashboard.</p>
    <div className="flex flex-col divide-y divide-line border-y border-line">{people.map((p) => <label key={p.id} className="flex items-center justify-between gap-4 py-2"><span className="font-medium">{p.name}</span><input className="input w-40! text-right tabular-nums" type="number" min="0.01" step="0.01" name={`t:${p.id}`} defaultValue={p.target ?? ""} /></label>)}</div></Form>}</ModalButton>;
}
/** Lists for the person who does the books. Plain links, so the browser downloads them. */
export function MonthEnd({ months, changed }: { months: { id: string; name: string }[]; changed: number }) {
  const [m, set] = useState(months[1].id), to = (w: string) => `/api/figures/${w}?month=${m}`;
  return <section className="card mt-6"><h2>Month end</h2><p className="hint mb-4 max-w-prose">Every line behind a month&apos;s totals, ready to compare with your bank. Changes lists anything added, edited or removed after that month had ended.</p>
    <div className="flex flex-wrap items-end gap-2"><label className="field"><span>Month</span><select className="input w-52!" value={m} onChange={(e) => set(e.target.value)}>{months.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <a className="btn" href={to("received")}>Money received</a><a className="btn" href={to("won")}>Deals won</a><a className="btn" href={to("changes")}>Changes since</a></div>
    {changed > 0 && <p className="mt-3 font-medium">{changed} {changed === 1 ? "entry" : "entries"} for {months.find((x) => x.id !== months[0].id)?.name ?? "last month"} changed after it ended.</p>}</section>;
}
