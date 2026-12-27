"use client";
import { Plus } from "lucide-react";
import { moveWaiting, saveNumber } from "@/app/actions/desk";
import { refreshNumbers, registerLine } from "@/app/actions/settings";
import { Form, ModalButton, RunButton } from "@/components/ui";
import { useState } from "react";
import type { PhoneLine, Template } from "@/lib/types";
type L = PhoneLine & { team: string; owner: string | null };
type O = { id: string; name: string }[];
export function Numbers({ lines, teams, people, cloud, templates, waiting }: { lines: L[]; teams: O; people: O; cloud: boolean; templates: Template[]; waiting: Record<string, number> }) {
  return <section className="card mb-6"><div className="mb-2 flex flex-wrap items-start justify-between gap-3"><div><h2>Your numbers</h2><p className="hint max-w-[60ch]">Replies always leave from the number the customer wrote to.</p></div>
    {cloud ? <RunButton run={refreshNumbers}>Refresh from Meta</RunButton> : <ModalButton title="Add number" label={<><Plus size={16} aria-hidden />Add number</>}>{(close) => <Editor teams={teams} people={people} done={close} />}</ModalButton>}</div>
    <ul className="divide-y divide-line">{lines.map((n) => <li key={n.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><strong>{n.label}</strong> <span className="text-muted">{n.display_phone}</span>{n.is_default && <span className="tag ml-2">Main</span>}<div className="hint">{n.team}{n.owner ? `, owned by ${n.owner}` : ", shared by the group"}{n.quality && n.quality !== "UNKNOWN" && ` · quality ${n.quality.toLowerCase()}`}</div>
      {n.health === "down" ? <p className="font-medium text-bad">Can&apos;t send: {n.health_note}</p> : cloud && !n.phone_number_id && <p className="font-medium text-bad">Not linked to Meta, so it can&apos;t send or receive.</p>}</div>
      <div className="flex flex-wrap gap-2">{(n.health === "down" || !n.active) && waiting[n.id] > 0 && <ModalButton title="Move waiting customers" label={`Move ${waiting[n.id]} waiting`} className="btn btn-brand">{(close) => <MoveWaiting n={n} count={waiting[n.id]} lines={lines} templates={templates} done={close} />}</ModalButton>}{cloud && n.phone_number_id && n.meta_status === "PENDING" && <ModalButton title={`Register ${n.label}`} label="Register" className="btn btn-brand">{(close) => <Form action={registerLine} submit="Register" onDone={close}><input type="hidden" name="id" value={n.id} />
        <p>Verifying a number in Meta isn&apos;t the last step. Registering switches it on for this app. If it is still used in the WhatsApp app on a phone, follow Meta&apos;s steps to move it first.</p>
        <label className="field"><span>Two-step verification PIN</span><input className="input max-w-40 tabular-nums" name="pin" required inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" maxLength={6} /><small>The number&apos;s 6-digit PIN. If it has none, choose one now and keep it safe: Meta asks for it again. We don&apos;t store it.</small></label></Form>}</ModalButton>}
      <ModalButton title={`Edit ${n.label}`} label="Edit">{(close) => <Editor n={n} teams={teams} people={people} done={close} />}</ModalButton></div></li>)}</ul></section>;
}
function MoveWaiting({ n, count, lines, templates, done }: { n: L; count: number; lines: L[]; templates: Template[]; done: () => void }) {
  const ok = lines.filter((x) => x.id !== n.id && x.active && x.health === "ok"), [t, set] = useState(templates[0]);
  if (!ok.length || !t) return <p>{ok.length ? "This needs an approved template, because these customers have never written to the other number. Add one in Settings, Templates." : "There is no other working number to move them to."}</p>;
  return <Form action={moveWaiting} submit={`Move ${count} ${count === 1 ? "customer" : "customers"}`} onDone={done}><input type="hidden" name="from" value={n.id} />
    <p>{count} {count === 1 ? "customer is" : "customers are"} waiting on {n.label}. Each gets this template from the other number and keeps the same person and place in the queue. Anyone who opted out stays where they are.</p>
    <label className="field"><span>Send from</span><select className="input" name="to">{ok.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
    <label className="field"><span>Template</span><select className="input" name="template" value={t.id} onChange={(e) => set(templates.find((x) => x.id === e.target.value)!)}>{templates.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.language}, {x.category.toLowerCase()})</option>)}</select></label>
    <p className="rounded-lg bg-sand px-3 py-2 whitespace-pre-wrap">{t.body}</p>
    {Array.from({ length: t.variable_count }, (_, i) => <label key={`${t.id}${i}`} className="field"><span>{`{{${i + 1}}}`}</span><input className="input" name="var" required defaultValue={i ? "" : "{first_name}"} />{!i && <small>{"{first_name}"} becomes each customer&apos;s name.</small>}</label>)}</Form>;
}
function Editor({ n, teams, people, done }: { n?: L; teams: O; people: O; done: () => void }) {
  return <Form action={saveNumber} submit="Save number" onDone={done}><input type="hidden" name="id" value={n?.id ?? ""} />
    <label className="field"><span>Name</span><input className="input" name="label" required maxLength={60} defaultValue={n?.label} placeholder="Priya, Sales" /></label>
    <label className="field"><span>Group</span><select className="input" name="team" defaultValue={n?.team_id ?? teams[0]?.id}>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select><small>Covers when the owner can&apos;t reply.</small></label>
    <label className="field"><span>Owner</span><select className="input" name="owner" defaultValue={n?.owner_id ?? ""}><option value="">Shared by the group</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><small>New customers on this number belong to this person.</small></label>
    {n && !n.is_default && <label className="flex items-center gap-2"><input type="checkbox" name="is_default" />Make this the main number</label>}</Form>;
}
