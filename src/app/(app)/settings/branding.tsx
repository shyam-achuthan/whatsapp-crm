"use client";
import { useEffect, useState } from "react";
import { saveBranding } from "@/app/actions/settings";
import { brandVars, Logo } from "@/components/bits";
import { Form } from "@/components/ui";
import { isHex } from "@/lib/util";
const SWATCHES = [["#d9480f", "Orange"], ["#0b7a5b", "Green"], ["#1f5fbf", "Blue"], ["#8a2f6b", "Plum"], ["#2b1d16", "Dark brown"]];
export function Branding({ ws, agency }: { agency: boolean; ws: { id: string; brand_name: string; brand_color: string; logo_file: string | null; domain: string | null; slug: string } }) {
  const [name, setName] = useState(ws.brand_name);
  const [color, setColor] = useState(ws.brand_color);
  const [file, setFile] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);
  useEffect(() => () => { if (file) URL.revokeObjectURL(file); }, [file]);
  const c = isHex(color) ? color : ws.brand_color;
  const mark = { id: ws.id, brand_name: name || "?", logo_file: removed ? null : ws.logo_file };
  // eslint-disable-next-line @next/next/no-img-element
  const logo = (s: number) => (file ? <img src={file} alt="" className="shrink-0 rounded-lg object-contain" style={{ width: s, height: s }} /> : <Logo ws={mark} size={s} />);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <div className="card"><Form key={ws.logo_file} action={saveBranding} submit="Rebrand" onDone={() => { setFile(null); setRemoved(false); }}>
        <label className="field"><span>Brand name</span><input className="input" name="brand_name" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="field"><span>Logo</span><div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-[#bfae96] p-3" style={brandVars(c)}>{logo(56)}<label className="btn focus-within:outline-2">Choose image<input className="sr-only" type="file" name="logo" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; setFile(f ? URL.createObjectURL(f) : null); }} /></label>{ws.logo_file && !removed && !file && <button type="button" className="btn" onClick={() => setRemoved(true)}>Remove</button>}</div><small>Square PNG, JPG or WebP, up to 2 MB.</small></div>
        <input type="hidden" name="remove_logo" value={removed ? "1" : ""} />
        <div className="field"><span>Colour</span><div className="flex flex-wrap items-center gap-2">{SWATCHES.map(([h, l]) => <button key={h} type="button" aria-label={l} title={l} aria-pressed={color === h} onClick={() => setColor(h)} className={`size-10 rounded-full border-2 border-card ${color === h ? "outline-2 outline-ink" : ""}`} style={{ background: h }} />)}<input type="color" className="h-10 w-12" aria-label="Pick a colour" value={c} onChange={(e) => setColor(e.target.value)} /><input className="input w-28!" name="brand_color" aria-label="Colour code" value={color} onChange={(e) => setColor(e.target.value)} /></div></div>
        {!agency ? ws.domain && <p><span className="font-semibold">Address</span><span className="block text-muted">{ws.domain}. Whoever runs this server can change it.</span></p> : <label className="field"><span>Custom domain</span><input className="input" name="domain" defaultValue={ws.domain ?? ""} placeholder="crm.yourclient.com" /><small>Point the domain at this server to show a branded sign-in page. Until then, use <code>/login?w={ws.slug}</code>.</small></label>}
      </Form></div>
      <div><h2 className="mb-2">Preview</h2><div className="flex overflow-hidden rounded-xl border border-line bg-paper" style={brandVars(c)} aria-hidden>
        <div className="w-36 shrink-0 bg-sand p-3"><div className="mb-4 flex items-center gap-2 font-bold">{logo(28)}<span className="truncate">{name}</span></div>{["Inbox", "Contacts", "Pipeline"].map((x, i) => <div key={x} className={`rounded-md px-2 py-1.5 text-sm ${i ? "" : "bg-card font-semibold"}`}>{x}</div>)}</div>
        <div className="flex min-w-0 flex-1 flex-col gap-2 p-4"><div className="self-start rounded-xl border border-line bg-white px-3 py-2">Weekend pe delivery hai?</div><div className="self-end rounded-xl bg-brand px-3 py-2 text-onbrand">Haan! Sat aur Sun dono din.</div><span className="btn btn-brand mt-6 self-end">Send</span></div>
      </div></div>
    </div>
  );
}
