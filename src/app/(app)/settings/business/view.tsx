"use client";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { saveStages } from "@/app/actions/settings";
import { Form } from "@/components/ui";
type S = { id: string; name: string; kind: string; k?: number };
export function Stages({ stages }: { stages: S[] }) {
  // Remounts when saved, so new stages pick up their real IDs.
  return <Editor key={stages.map((s) => s.id).join()} stages={stages} />;
}
function Editor({ stages }: { stages: S[] }) {
  const [l, set] = useState(stages.map((s, k) => ({ ...s, k })));
  const swap = (i: number, j: number) => { const n = [...l]; [n[i], n[j]] = [n[j], n[i]]; set(n); };
  return <Form action={saveStages} submit="Save stages">{l.map((s, i) => <div key={s.k} className="flex items-center gap-1"><input type="hidden" name="id" value={s.id} /><input className="input" name="name" aria-label={`Stage ${i + 1} name`} required value={s.name} onChange={(e) => set(l.map((x) => (x === s ? { ...x, name: e.target.value } : x)))} /><select className="input w-24!" name="kind" aria-label={`Stage ${i + 1} type`} value={s.kind} onChange={(e) => set(l.map((x) => (x === s ? { ...x, kind: e.target.value } : x)))}><option value="open">Open</option><option value="won">Won</option><option value="lost">Lost</option></select>
    <button type="button" className="icon-btn disabled:opacity-30" disabled={!i} aria-label="Move up" onClick={() => swap(i, i - 1)}><ArrowUp size={16} /></button><button type="button" className="icon-btn disabled:opacity-30" disabled={i === l.length - 1} aria-label="Move down" onClick={() => swap(i, i + 1)}><ArrowDown size={16} /></button><button type="button" className="icon-btn" aria-label="Remove stage" onClick={() => set(l.filter((x) => x !== s))}><Trash2 size={16} /></button></div>)}
    <button type="button" className="btn self-start" onClick={() => set([...l, { id: "", name: "", kind: "open", k: Date.now() }])}><Plus size={16} aria-hidden />Add stage</button></Form>;
}
