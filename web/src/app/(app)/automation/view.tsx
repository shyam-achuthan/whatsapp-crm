"use client";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { deleteAutomation, saveAutomation, toggleAutomation } from "@/app/actions/settings";
import { Empty, Page } from "@/components/bits";
import { Modal, RunButton, Toggle, useRun } from "@/components/ui";
import type { Action, Automation, Template, Trigger } from "@/lib/types";

const TRIGGERS: Record<Trigger, string> = { first_message: "A customer writes for the first time", keyword: "A message contains a keyword", outside_hours: "A message arrives outside business hours", no_reply: "A customer goes quiet after our reply" };
const ACTIONS: Record<Action["type"], string> = { send_text: "Send a message", send_buttons: "Send a message with buttons", send_template: "Send a template", add_tag: "Add a tag", handoff: "Hand over to a person" };
const describe = (a: Action, t: Template[]) => a.type === "add_tag" ? `Tag as ${a.tag}` : a.type === "handoff" ? "Hand over to a person" : a.type === "send_template" ? `Send template ${t.find((x) => x.id === a.template_id)?.name ?? "(removed)"}` : a.type === "send_buttons" ? `Send “${a.text}” with ${a.buttons.join(", ")}` : `Send “${a.text}”`;
type R = Automation & { runs: number };
export function Rules({ rules, templates, aiOn }: { rules: R[]; templates: Template[]; aiOn: boolean }) {
  const [edit, setEdit] = useState<R | "new" | null>(null);
  const [run, busy] = useRun();
  return (
    <Page title="Automation" intro="Rules answer first. If none matches, the AI replies. Keyword rules win over the first-message rule." actions={<button className="btn btn-brand" onClick={() => setEdit("new")}><Plus size={16} aria-hidden />Add rule</button>}>
      {!rules.length ? <Empty title="No rules yet">Add one to greet new customers, answer keywords, or follow up when someone goes quiet.</Empty> : <ul className="card divide-y divide-line p-0!">{rules.map((r) => (
        <li key={r.id} className="flex items-start gap-3 p-4"><Toggle label={`Rule ${r.name}`} on={r.enabled} disabled={busy} onChange={(v) => run(() => toggleAutomation(r.id, v))} />
          <div className="min-w-0 flex-1"><button className="link text-left" onClick={() => setEdit(r)}>{r.name}</button><p><span className="text-muted">When:</span> {TRIGGERS[r.trigger]}{r.trigger === "keyword" && ` (${r.keywords.join(", ")})`}{r.trigger === "no_reply" && ` for ${r.delay_hours} ${r.delay_hours === 1 ? "hour" : "hours"}`}</p>
            <p className="break-words"><span className="text-muted">Then:</span> {r.actions.map((a) => describe(a, templates)).join(" → ")}</p>
            {r.trigger === "outside_hours" && aiOn && <p className="hint">While AI replies are on, this goes out when a person has to answer. Once a night for each customer.</p>}</div>
          <span className="hint hidden whitespace-nowrap sm:block">{r.runs} runs in 30 days</span><RunButton className="icon-btn" label="Delete rule" confirm={`Delete the rule "${r.name}"?`} run={() => deleteAutomation(r.id)}><Trash2 size={17} /></RunButton></li>))}</ul>}
      <Modal wide open={!!edit} onClose={() => setEdit(null)} title={edit === "new" ? "Add rule" : "Edit rule"}>{edit && <Editor rule={edit === "new" ? null : edit} templates={templates} done={() => setEdit(null)} />}</Modal>
    </Page>
  );
}
const blank = (type: Action["type"], t: Template[]): Action => type === "send_buttons" ? { type, text: "", buttons: ["", ""] } : type === "send_template" ? { type, template_id: t[0]?.id ?? "", variables: Array(t[0]?.variable_count ?? 0).fill("{first_name}") } : type === "add_tag" ? { type, tag: "" } : type === "handoff" ? { type } : { type: "send_text", text: "" };
function Editor({ rule, templates, done }: { rule: R | null; templates: Template[]; done: () => void }) {
  const [v, set] = useState({ name: rule?.name ?? "", trigger: (rule?.trigger ?? "keyword") as Trigger, keywords: rule?.keywords.join(", ") ?? "", delay_hours: rule?.delay_hours ?? 4, actions: rule?.actions ?? [blank("send_text", templates)] });
  const [err, setErr] = useState("");
  const [run, busy] = useRun();
  const put = (i: number, a: Action) => set({ ...v, actions: v.actions.map((x, j) => (j === i ? a : x)) });
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); setErr(""); run(async () => { const r = await saveAutomation({ ...v, id: rule?.id }); if (r?.error) { setErr(r.error); return { ok: "" }; } done(); return r; }); }}>
      <label className="field"><span>Name</span><input className="input" value={v.name} required onChange={(e) => set({ ...v, name: e.target.value })} /></label>
      <label className="field"><span>When</span><select className="input" value={v.trigger} onChange={(e) => set({ ...v, trigger: e.target.value as Trigger })}>{Object.entries(TRIGGERS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {v.trigger === "keyword" && <label className="field"><span>Keywords</span><input className="input" value={v.keywords} onChange={(e) => set({ ...v, keywords: e.target.value })} placeholder="price, cost, kitna" /><small>Separate with commas. Button labels work too.</small></label>}
      {v.trigger === "no_reply" && <label className="field"><span>Hours to wait</span><input className="input" type="number" min={1} max={720} value={v.delay_hours} onChange={(e) => set({ ...v, delay_hours: Number(e.target.value) })} /><small>After 24 hours only templates can be sent, and only to people who opted in. Only one follow-up goes out for each silence, so with two of these rules the shorter wait wins.</small></label>}
      <fieldset className="flex flex-col gap-3"><legend className="mb-2 font-semibold">Then</legend>{v.actions.map((a, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-lg bg-sand p-3"><div className="flex gap-2"><select className="input" aria-label={`Action ${i + 1}`} value={a.type} onChange={(e) => put(i, blank(e.target.value as Action["type"], templates))}>{Object.entries(ACTIONS).map(([k, l]) => <option key={k} value={k} disabled={k === "send_template" && !templates.length}>{l}</option>)}</select>{v.actions.length > 1 && <button type="button" className="icon-btn" aria-label={`Remove action ${i + 1}`} onClick={() => set({ ...v, actions: v.actions.filter((_, j) => j !== i) })}><Trash2 size={17} /></button>}</div>
          {(a.type === "send_text" || a.type === "send_buttons") && <textarea className="input" rows={3} aria-label="Message" placeholder="Hi {first_name}, thanks for writing!" value={a.text} onChange={(e) => put(i, { ...a, text: e.target.value })} />}
          {a.type === "send_buttons" && <div className="grid gap-2 sm:grid-cols-3">{[0, 1, 2].map((n) => <input key={n} className="input" maxLength={20} aria-label={`Button ${n + 1}`} placeholder={`Button ${n + 1}`} value={a.buttons[n] ?? ""} onChange={(e) => { const b = [0, 1, 2].map((x) => (x === n ? e.target.value : a.buttons[x] ?? "")); while (b.length && !b.at(-1)) b.pop(); put(i, { ...a, buttons: b }); }} />)}</div>}
          {a.type === "add_tag" && <input className="input" aria-label="Tag" placeholder="hot lead" value={a.tag} onChange={(e) => put(i, { ...a, tag: e.target.value })} />}
          {a.type === "send_template" && <><select className="input" aria-label="Template" value={a.template_id} onChange={(e) => put(i, { ...a, template_id: e.target.value, variables: Array(templates.find((t) => t.id === e.target.value)?.variable_count ?? 0).fill("{first_name}") })}>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>{a.variables.map((x, n) => <input key={n} className="input" aria-label={`Value ${n + 1}`} value={x} onChange={(e) => put(i, { ...a, variables: a.variables.map((y, m) => (m === n ? e.target.value : y)) })} />)}</>}
        </div>))}{v.actions.length < 6 && <button type="button" className="btn self-start" onClick={() => set({ ...v, actions: [...v.actions, blank("add_tag", templates)] })}><Plus size={16} aria-hidden />Add action</button>}</fieldset>
      {err && <p role="alert" className="rounded-lg bg-[#fbe9e5] px-3 py-2 font-medium text-bad">{err}</p>}
      <button className="btn btn-brand self-start" disabled={busy}>{busy ? "Working…" : "Save rule"}</button>
    </form>
  );
}
