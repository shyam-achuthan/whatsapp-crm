"use client";
import { useEffect, useState } from "react";
import { Paperclip } from "lucide-react";
import Link from "@/components/link";
import { TemplateFile } from "@/components/template-file";
import { sendAnyway, retryBroadcast, controlBroadcast, countAudience, createBroadcast, deleteSegment, saveSegment } from "@/app/actions/crm";
import { Form, Modal, RunButton } from "@/components/ui";
import type { Audience } from "@/lib/broadcasts";
import type { Template } from "@/lib/types";
import { around, fillVars, personalize } from "@/lib/util";

export function Controls({ id, status, failed = 0, holding = false }: { id: string; status: string; failed?: number; holding?: boolean }) {
  return <span className="flex justify-end gap-1">
    {holding && status === "scheduled" && <RunButton confirm="Send the rest now, even though customers are waiting?" run={() => sendAnyway(id)}>Send anyway</RunButton>}
    {status === "running" && <RunButton run={() => controlBroadcast(id, "paused")}>Pause</RunButton>}
    {status === "paused" && <RunButton run={() => controlBroadcast(id, "running")}>Resume</RunButton>}
    {failed > 0 && ["paused", "completed"].includes(status) && <RunButton label="Send again to those that failed" confirm={status === "paused" ? `Resume, and also try again for the ${failed} ${failed === 1 ? "person" : "people"} it failed for?` : `Send it again to the ${failed} ${failed === 1 ? "person" : "people"} it failed for? Nobody else gets it.`} run={() => retryBroadcast(id)}>{status === "paused" ? `Resume and retry ${failed}` : `Send again to ${failed}`}</RunButton>}
    {["scheduled", "running", "paused"].includes(status) && <RunButton className="btn btn-danger" label="Cancel broadcast" confirm="Stop this broadcast? People who haven't received it won't get it." run={() => controlBroadcast(id, "canceled")}>Cancel</RunButton>}
  </span>;
}
/** The rest between broadcasts is a sending rule, not part of who the audience is. */
const clean = ({ gap: _, ...a }: Audience) => Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)).sort(([x], [y]) => x.localeCompare(y)).map(([k, v]) => [k, Array.isArray(v) ? [...v].sort() : v]));
const same = (a: Audience, b: Audience) => JSON.stringify(clean(a)) === JSON.stringify(clean(b));
export function NewBroadcast({ templates, tags, numbers, sources, saved }: { sources: string[]; saved: { id: string; name: string; filter: Audience }[]; numbers: { id: string; label: string }[]; templates: Template[]; tags: { t: string; n: number }[] }) {
  const [t, setT] = useState(templates[0]);
  const [vars, setVars] = useState<string[]>(["{first_name}"]);
  const [a, setA] = useState<Audience>({ gap: 3 }), [naming, setNaming] = useState(false), set = (x: Partial<Audience>) => setA(JSON.parse(JSON.stringify({ ...a, ...x }))), match = saved.find((x) => same(x.filter, a));
  const [n, setN] = useState<{ all: number; now: number } | null>(null);
  const [when, setWhen] = useState(""), [file, setFile] = useState("");
  useEffect(() => { let live = true; setN(null); void countAudience(a).then((r) => live && setN(r?.data ?? { all: 0, now: 0 })); return () => { live = false; }; }, [a]);
  const preview = fillVars(t.body, Array.from({ length: t.variable_count }, (_, i) => personalize(vars[i] ?? "", { name: "Riya Sharma", company: "Acme", wa_id: "919800000001" }) || `{{${i + 1}}}`));
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <div className="card"><Form action={createBroadcast} submit={when ? "Schedule broadcast" : n?.now ? `Send to ${n.now.toLocaleString("en")} ${n.now === 1 ? "person" : "people"}` : "Send broadcast"} footer={<Link className="btn" href="/broadcasts">Cancel</Link>}>
        <label className="field"><span>Name</span><input className="input" name="name" required placeholder="Weekend sale" /><small>Only your team sees this.</small></label>
        <label className="field"><span>Send from</span><select className="input" name="number">{numbers.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
        <label className="field"><span>Template</span><select className="input" name="template" value={t.id} onChange={(e) => { setT(templates.find((x) => x.id === e.target.value)!); setFile(""); }}>{templates.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.language}, {x.category.toLowerCase()})</option>)}</select></label>
        {Array.from({ length: t.variable_count }, (_, i) => <label key={i} className="field"><span>Fill in “{around(t.body, i + 1)}”</span><input className="input" name="var" required value={vars[i] ?? ""} onChange={(e) => setVars(Object.assign([...vars], { [i]: e.target.value }))} />{i === 0 && <small>{"{name}, {first_name}, {company} and {phone} fill in from each contact."}</small>}</label>)}
        <TemplateFile key={t.id} t={t} note="Everyone gets the same one." onName={setFile} />
        <fieldset className="flex flex-col gap-4 border-t border-line pt-5"><legend className="sr-only">Audience</legend><div><h2>Audience</h2><p className="hint">Only people who agreed to hear from you are ever included.</p></div>
          {saved.length > 0 && <div className="flex flex-wrap gap-2">{saved.map((x) => <button key={x.id} type="button" className="btn" aria-pressed={same(x.filter, a)} onClick={() => setA({ ...x.filter, gap: a.gap })}>{x.name}</button>)}</div>}
          {tags.length > 0 && <div><p className="mb-1 font-semibold">With any of these tags</p><div className="flex flex-wrap gap-2">{tags.map((g) => { const on = !!a.tags?.includes(g.t); return <label key={g.t} className={`btn ${on ? "border-ink! bg-sand" : ""}`}><input type="checkbox" checked={on} onChange={(e) => set({ tags: e.target.checked ? [...(a.tags ?? []), g.t] : a.tags!.filter((x) => x !== g.t) })} />{g.t} <span className="text-muted">{g.n}</span></label>; })}</div></div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="field"><span>Last wrote to you</span><select className="input" value={a.wrote ? `w${a.wrote}` : a.quiet ? `q${a.quiet}` : ""} onChange={(e) => { const [k, d] = [e.target.value[0], Number(e.target.value.slice(1))]; set({ wrote: k === "w" ? d : undefined, quiet: k === "q" ? d : undefined }); }}><option value="">Any time</option><option value="w7">In the last 7 days</option><option value="w30">In the last 30 days</option><option value="w90">In the last 90 days</option><option value="q30">Not for 30 days or more</option><option value="q60">Not for 60 days or more</option><option value="q90">Not for 90 days or more</option></select></label>
            <label className="field"><span>Bought before</span><select className="input" value={a.bought ?? ""} onChange={(e) => set({ bought: (e.target.value || undefined) as Audience["bought"] })}><option value="">Doesn&apos;t matter</option><option value="yes">Yes, has a won deal</option><option value="no">Not yet</option></select></label>
            {sources.length > 0 && <label className="field"><span>Came from</span><select className="input" value={a.source ?? ""} onChange={(e) => set({ source: e.target.value || undefined })}><option value="">Anywhere</option>{sources.map((x) => <option key={x}>{x}</option>)}</select></label>}
            <label className="field"><span>Give people a rest</span><select className="input" value={a.gap ?? ""} onChange={(e) => set({ gap: Number(e.target.value) || undefined })}>{[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>Skip if messaged in the last {d === 1 ? "day" : `${d} days`}</option>)}<option value="">Don&apos;t skip anyone</option></select><small>Counts other broadcasts, not chats.</small></label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-sand px-4 py-3"><p aria-live="polite"><strong className="text-xl tabular-nums">{n === null ? "…" : n.now.toLocaleString("en")}</strong> {n?.now === 1 ? "person" : "people"}{n && n.all > n.now && <span className="hint block">{(n.all - n.now).toLocaleString("en")} left out for now, because they got a broadcast recently or are waiting for your reply</span>}</p>
            {match ? <RunButton label={`Remove ${match.name}`} confirm="Remove this saved audience? Broadcasts that used it aren't affected." run={() => deleteSegment(match.id)}>Remove saved audience</RunButton> : Object.keys(clean(a)).length > 0 && <button type="button" className="btn" onClick={() => setNaming(true)}>Save this audience</button>}</div></fieldset>
        <input type="hidden" name="filter" value={JSON.stringify(a)} />
        <label className="field"><span>Send at</span><input className="input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /><small>Leave empty to send now. Sent between 9:00 and 20:00. A long one continues the next morning.</small></label>
        <label className="field"><span>If your team falls behind</span><select className="input" name="hold" defaultValue="10">{[0, 5, 10, 25].map((x) => <option key={x} value={x}>{x ? `Wait while more than ${x} customers are late` : "Wait while any customer is late"}</option>)}<option value="">Keep sending</option></select><small>Replies to a broadcast land on the same people. It carries on by itself once they catch up.</small></label>
        <input type="hidden" name="when" value={when && !Number.isNaN(Date.parse(when)) ? new Date(when).toISOString() : ""} />
      </Form></div>
      <Modal open={naming} onClose={() => setNaming(false)} title="Save this audience"><Form action={saveSegment} submit="Save audience" onDone={() => setNaming(false)}><input type="hidden" name="filter" value={JSON.stringify(a)} /><label className="field"><span>Name</span><input className="input" name="name" required maxLength={60} placeholder="Quiet customers who bought" /><small>People join and leave it on their own as things change.</small></label></Form></Modal>
      <aside><h2 className="mb-2">Preview</h2><div className="rounded-xl bg-sand p-4"><div className="ml-6 rounded-xl bg-brand px-3.5 py-2 whitespace-pre-wrap text-onbrand">{t.header && <span className="mb-1.5 flex items-center gap-2 rounded-lg bg-black/10 px-3 py-2 font-semibold"><Paperclip size={16} aria-hidden className="shrink-0" /><span className="truncate">{file || t.file_name || { IMAGE: "Your picture", VIDEO: "Your video", DOCUMENT: "Your document" }[t.header]}</span></span>}{preview}</div></div><p className="hint mt-2">Meta bills most template messages. Check current rates for the countries you send to.</p></aside>
    </div>
  );
}
