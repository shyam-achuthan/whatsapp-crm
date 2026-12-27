"use client";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { findContacts } from "@/app/actions/deals";
import { contactName } from "@/components/bits";

export interface Hit { id: string; name: string; wa_id: string | null; username: string | null }
/** Searches on the server, so it works with any number of contacts. */
export function ContactPicker({ label = "Contact", start = "", except, onPick }: { label?: string; start?: string; except?: string; onPick?: (c: Hit) => void }) {
  const [q, setQ] = useState(start), [hits, setHits] = useState<Hit[]>([]), [pick, setPick] = useState<string>("");
  useEffect(() => { let on = true; const t = setTimeout(() => findContacts(q).then((r) => on && setHits((r?.data ?? []).filter((x: Hit) => x.id !== except))), 200); return () => { on = false; clearTimeout(t); }; }, [q, except]);
  return <fieldset><legend className="mb-1 font-semibold">{label}</legend><label className="relative block"><Search size={16} aria-hidden className="absolute top-3 left-3 text-muted" /><input className="input pl-9!" value={q} onChange={(e) => { setQ(e.target.value); setPick(""); }} placeholder="Search by name or number" aria-label="Search contacts" /></label>
    <ul className="mt-1 h-44 overflow-y-auto rounded-lg border border-line">{hits.map((c) => <li key={c.id}><label className={`flex min-h-10 items-center gap-2 px-3 hover:bg-sand ${pick === c.id ? "bg-sand font-semibold" : ""}`}><input type="radio" name="contact" value={c.id} required checked={pick === c.id} onChange={() => setPick(c.id)} />{contactName(c)}{c.name && c.wa_id && <span className="hint">+{c.wa_id}</span>}</label></li>)}{!hits.length && <li className="px-3 py-2 text-muted">No contacts match.</li>}</ul>
    {onPick && <button type="button" className="btn btn-brand mt-4" disabled={!hits.some((c) => c.id === pick)} onClick={() => onPick(hits.find((c) => c.id === pick)!)}>Continue</button>}</fieldset>;
}
