"use client";
import { useEffect, useState } from "react";
import { deleteLeave, saveHours, saveLeave, setAvailable } from "@/app/actions/desk";
import { WINDOW_MS } from "@/lib/util";
import { hhmm, toMins, type Hours } from "@/lib/hours";
import { Form, LocalTime, Modal, RunButton, Toggle, useRun } from "@/components/ui";

export const span = (ms: number) => { const m = Math.max(1, Math.round(Math.abs(ms) / 60_000)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}` : m < 2160 ? "1 day" : `${Math.round(m / 1440)} days`; };
/** Counts down to the time promised to the customer. */
export function Due({ at, since, escalated, promised }: { at: Date | string; since: Date | string; escalated?: boolean; promised?: boolean }) {
  const [now, set] = useState<number | null>(null);
  useEffect(() => { set(Date.now()); const t = setInterval(() => set(Date.now()), 10_000); return () => clearInterval(t); }, []);
  if (now === null) return null;
  const left = new Date(at).getTime() - now, total = new Date(at).getTime() - new Date(since).getTime();
  return left <= 0 ? <span className="tag bg-bad! text-white"><span>{span(left)} late{escalated && <span className="max-[24rem]:hidden">, nobody free</span>}</span></span> : <span className={`tag ${left < total * 0.4 ? "bg-[#ffe3a3]!" : ""}`}>{promised ? "Promised in" : "Reply in"} {span(left)}</span>;
}
/** After 24 hours WhatsApp only lets templates through. Shown for the last four hours, while a normal reply still works. */
export function Closing({ at }: { at: Date | string }) {
  const [now, set] = useState<number | null>(null);
  useEffect(() => { set(Date.now()); const t = setInterval(() => set(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const left = now === null ? 0 : +new Date(at) + WINDOW_MS - now;
  return left > 0 && left < 4 * 3600_000 ? <span className="tag border border-bad/50 text-bad">Window closes in {span(left)}</span> : null;
}
export function Availability({ on, id, name, leave }: { on: boolean; id?: string; name?: string; leave?: Date | string | null }) {
  const [run, busy] = useRun(), [ask, setAsk] = useState(false), up = on && !leave;
  return <span className="flex items-center justify-between gap-3"><span className="font-medium">{leave ? "On leave" : on ? "Available" : "Away"}</span><Toggle on={up} disabled={busy} label={name ? `${name} is available for chats` : "Available for chats"} onChange={(v) => (leave ? setAsk(true) : run(() => setAvailable(v, id)))} />
    {leave && <Modal open={ask} onClose={() => setAsk(false)} title={name ? `${name} is on leave` : "You're on leave"}><p>The leave runs until <strong><LocalTime at={leave} mode="full" /></strong>. No chats come {name ? "to them" : "to you"} before then.</p><div className="mt-5 flex justify-end gap-2"><button type="button" className="btn" onClick={() => setAsk(false)}>Keep the leave</button><button type="button" className="btn btn-brand" disabled={busy} onClick={() => run(() => setAvailable(true, id, true), () => setAsk(false))}>End it now</button></div></Modal>}</span>;
}
/** One week, filled in from the opening hours. The same hours can go to several people at once. */
export function HoursForm({ id, name, hours, usual, others, done }: { id: string; name: string; hours: Hours | null; usual: Hours; others: { id: string; name: string }[]; done: () => void }) {
  const [week, set] = useState<Hours>(hours ?? usual), last = (d: number) => week[d] ?? usual.find(Boolean) ?? [540, 1080];
  return <Form action={saveHours} submit="Save hours" onDone={done}><input type="hidden" name="user" value={id} />
    <p className="text-muted">{name} becomes Available at the start and Away at the end. Switching by hand still works, until the next start or end. Leave always comes first.</p>
    <ul className="divide-y divide-line border-y border-line">{[1, 2, 3, 4, 5, 6, 0].map((d) => { const day = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d], x = week[d], put = (v: Hours[number]) => set(week.map((w, i) => (i === d ? v : w))); return <li key={d} className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 py-1.5"><label className="flex min-h-10 items-center gap-2 font-medium"><input type="checkbox" name={`on${d}`} checked={!!x} onChange={(e) => put(e.target.checked ? last(d) : null)} />{day}</label>
      {x ? <span className="flex items-center gap-2"><input className="input w-26! px-2! text-center tabular-nums [&::-webkit-calendar-picker-indicator]:hidden" type="time" name={`from${d}`} required aria-label={`${day} start`} value={hhmm(x[0])} onChange={(e) => { const m = toMins(e.target.value); if (m !== null) put([m, x[1]]); }} /><span className="text-muted">to</span><input className="input w-26! px-2! text-center tabular-nums [&::-webkit-calendar-picker-indicator]:hidden" type="time" name={`to${d}`} required aria-label={`${day} end`} value={hhmm(x[1])} onChange={(e) => { const m = toMins(e.target.value); if (m !== null) put([x[0], m]); }} /></span> : <span className="text-muted">Off</span>}</li>; })}</ul>
    {others.length > 0 && <details><summary className="link">Use the same hours for others</summary><div className="mt-2 flex max-h-40 flex-wrap gap-x-4 overflow-y-auto">{others.map((o) => <label key={o.id} className="flex min-h-10 items-center gap-1.5"><input type="checkbox" name="user" value={o.id} />{o.name}</label>)}</div></details>}</Form>;
}
export interface Leave { id: string; name: string; cover: string | null; starts_at: Date; ends_at: Date }
export function LeavePlanner({ leave, people, self, who }: { leave: Leave[]; people: { id: string; name: string }[]; self?: string; /** Plans for this one colleague. */ who?: string }) {
  // The browser knows the person's time zone, so times are sent as absolute moments.
  const save = async (_: any, f: FormData) => { for (const k of ["starts", "ends"]) { const d = new Date(String(f.get(k))); if (!Number.isNaN(+d)) f.set(k, d.toISOString()); } return saveLeave(null, f); };
  return <>
    {leave.length > 0 && <ul className="mb-4 divide-y divide-line">{leave.map((l) => <li key={l.id} className="flex items-center justify-between gap-3 py-2"><div><strong>{l.name}</strong><div className="hint"><LocalTime at={l.starts_at} mode="full" /> to <LocalTime at={l.ends_at} mode="full" /> · {l.cover ? `${l.cover} covers` : "the group covers"}</div></div><RunButton run={() => deleteLeave(l.id)}>Remove</RunButton></li>)}</ul>}
    <Form action={save} submit="Add leave" submitClass={who ? "btn" : undefined} reset>
      {who && <input type="hidden" name="user" value={who} />}{!self && !who && <label className="field"><span>Who</span><select className="input" name="user" required defaultValue=""><option value="" disabled>Choose a person</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      <div className="grid gap-3 sm:grid-cols-2"><label className="field"><span>From</span><input className="input" type="datetime-local" name="starts" required /></label><label className="field"><span>Until</span><input className="input" type="datetime-local" name="ends" required /></label></div>
      <label className="field"><span>Covered by</span><select className="input" name="cover" defaultValue=""><option value="">Whoever is free in the group</option>{people.filter((p) => p.id !== (self ?? who)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    </Form></>;
}
