"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BASES, PERIODS, viewUrl, type Basis, type DealView } from "@/lib/period";
import { PickThen } from "./ui";
/** Dates for any list of deals. "Choose dates" opens two fields, and one of them may stay empty. */
export function Period({ v, path = "/pipeline", bases = ["added", "closed", "due"] }: { v: DealView; path?: string; bases?: Basis[] }) {
  const router = useRouter(), [own, setOwn] = useState(false), go = (c: Partial<DealView>) => router.push(viewUrl(v, c, path)), custom = own || v.when === "custom";
  return <>
    <PickThen quick submit="Show" className="w-auto!" label="Dates" value={own ? "custom" : v.when} onPick={(when) => { setOwn(when === "custom"); if (when !== "custom") go({ when, from: "", to: "" }); }}><option value="">Any date</option>{Object.entries(PERIODS).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</PickThen>
    {custom && <form key={v.from + v.to} className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), from = String(f.get("from")), to = String(f.get("to")); if (!from && !to) return; setOwn(false); go({ when: "custom", from, to }); }}>
      <input className="input w-38!" type="date" name="from" defaultValue={v.from} aria-label="From" /><span className="text-muted">to</span><input className="input w-38!" type="date" name="to" defaultValue={v.to} aria-label="To, included" /><button className="btn">Show dates</button></form>}
    {v.when && <PickThen quick submit="Show" className="w-auto!" label="Which date" value={v.by} onPick={(by) => go({ by: by as Basis, sort: by as Basis, down: by !== "due" })}>{bases.map((b) => <option key={b} value={b}>{b === "due" && v.who === "renewals" ? "Next date" : BASES[b]}</option>)}</PickThen>}
  </>;
}
