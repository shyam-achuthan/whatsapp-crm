"use client";
import { Wrench } from "lucide-react";
import { useState } from "react";
import { useTool } from "@/app/actions/tools";
import { Form, Modal } from "@/components/ui";
import type { Tool } from "@/lib/tools";

const label = (k: string, p: any) => p?.title ?? k.replace(/[_-]+/g, " ").replace(/^./, (x) => x.toUpperCase());
function Field({ k, p, required }: { k: string; p: any; required: boolean }) {
  const type = Array.isArray(p?.type) ? p.type.find((x: string) => x !== "null") : p?.type, name = `arg.${k}`;
  const text = `${label(k, p)}${required ? "" : " (optional)"}`;
  const input = p?.enum ? <select className="input" name={name} required={required} defaultValue={p.default ?? ""}><option value="">Choose</option>{p.enum.map((x: any) => <option key={String(x)} value={String(x)}>{String(x)}</option>)}</select>
    : type === "boolean" ? <select className="input" name={name} defaultValue={String(p.default ?? "")}><option value="">Not set</option><option value="true">Yes</option><option value="false">No</option></select>
      : type === "number" || type === "integer" ? <input className="input" name={name} type="number" step={type === "integer" ? 1 : "any"} required={required} defaultValue={p.default} />
        : type === "string" ? <input className="input" name={name} required={required} defaultValue={p.default} /> : <textarea className="input font-mono" name={name} rows={3} required={required} placeholder="JSON" />;
  return <label className="field"><span>{text}</span>{input}{p?.description && <small>{p.description}</small>}</label>;
}
/** Shows JSON results as readable rows. Anything else is shown as it came. */
export function Result({ text, onPick, picked = [] }: { text: string; onPick?: (line: string) => void; picked?: string[] }) {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return <p className="break-words whitespace-pre-wrap">{text}</p>; }
  const show = (x: unknown) => (x && typeof x === "object" ? Object.entries(x).map(([k, y]) => `${k}: ${typeof y === "object" ? JSON.stringify(y) : y}`).join(", ") : String(x));
  const rows = Array.isArray(v) ? v : [v];
  if (!rows.length) return <p>Nothing found.</p>;
  return <ul className="divide-y divide-line">{rows.map((r, i) => <li key={i} className="py-2">{r && typeof r === "object" ? <dl className="grid grid-cols-[auto_1fr] gap-x-4">{Object.entries(r).map(([k, x]) => <div key={k} className="contents"><dt className="py-1 text-muted">{label(k, null)}</dt><dd className="flex min-w-0 items-start justify-between gap-3"><span className="min-w-0 py-1 break-words">{show(x)}</span>{onPick && x !== null && x !== "" && (() => { const line = `${label(k, null)}: ${show(x)}`, key = `${i}.${line}`, on = picked.includes(key); return <button type="button" className="link min-h-9 shrink-0 px-1 font-semibold aria-disabled:text-muted aria-disabled:no-underline" aria-disabled={on} aria-label={on ? `${label(k, null)} is in your reply` : `Add ${label(k, null)} to your reply`} onClick={() => { if (!on) onPick(key); }}>{on ? "Added" : "Add"}</button>; })()}</dd></div>)}</dl> : String(r)}</li>)}</ul>;
}
export function LookUp({ tools, id, phone, onUse }: { tools: Tool[]; id: string; phone: string | null; onUse?: (t: string) => void }) {
  const [open, setOpen] = useState(false), [pick, setPick] = useState(tools[0].id), [res, setResult] = useState<string | null>(null), [picked, setPicked] = useState<string[]>([]);
  const setRes = (r: string | null) => { setResult(r); setPicked([]); };
  // Only the lines someone chooses go into the reply. A lookup can also return things the customer shouldn't see.
  const pick1 = onUse && ((key: string) => { setPicked((p) => [...p, key]); onUse(key.slice(key.indexOf(".") + 1)); });
  const t = tools.find((x) => x.id === pick) ?? tools[0];
  const { [t.phone_param ?? ""]: _, ...props } = t.input_schema.properties ?? {};
  const blocked = !!t.phone_param && !phone;
  return <><button type="button" className="btn" onClick={() => { setRes(null); setOpen(true); }}><Wrench size={16} aria-hidden />Tools</button>
    <Modal open={open} onClose={() => setOpen(false)} title="Use a tool" wide>
      <label className="field mb-4"><span>Tool</span><select className="input" value={t.id} onChange={(e) => { setPick(e.target.value); setRes(null); }}>{tools.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select>{t.description && <small>{t.description}</small>}</label>
      {blocked ? <p className="text-muted">This customer hides their phone number, so their records can&apos;t be looked up.</p> : <Form key={t.id} action={useTool} submit={t.read_only ? "Look up" : "Make the change"} onDone={(r) => setRes(r.data)}>
        <input type="hidden" name="conversation" value={id} /><input type="hidden" name="tool" value={t.id} />
        {t.phone_param && <p className="hint">For this customer only: +{phone}</p>}
        {Object.entries(props).map(([k, p]) => <Field key={k} k={k} p={p} required={!!t.input_schema.required?.includes(k)} />)}
        {!t.read_only && <label className="flex items-start gap-2"><input type="checkbox" name="confirm" className="mt-1.5" required />This may change data in your system. I&apos;ve checked the details.</label>}
      </Form>}
      {res !== null && <section className="mt-4 rounded-lg bg-sand px-3 py-2" aria-live="polite">{pick1 && /^[[{]/.test(res) && <p className="hint pt-1">Add the lines your customer needs. You can still edit them before sending.</p>}<Result text={res} onPick={pick1} picked={picked} />{onUse && !/^[[{]/.test(res) && <button type="button" className="btn mt-2" onClick={() => { onUse(res); setOpen(false); }}>Put in reply</button>}</section>}
    </Modal></>;
}
