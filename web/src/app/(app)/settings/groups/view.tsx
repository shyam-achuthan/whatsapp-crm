"use client";
import { Plus } from "lucide-react";
import { deleteTeam, saveTeam } from "@/app/actions/desk";
import { Form, ModalButton, RunButton } from "@/components/ui";
import type { Team } from "@/lib/types";
type T = Team & { members: string[]; leads: string[]; numbers: string[] };
type P = { id: string; name: string };
export function Groups({ teams, people, hours }: { teams: T[]; people: P[]; hours: string }) {
  const name = (id: string) => people.find((p) => p.id === id)?.name;
  return <>
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><p className="max-w-[60ch] text-muted">Colleagues in a group cover for each other. If someone doesn&apos;t reply in time, the chat moves to the next person. The customer keeps the same number and owner.</p>
      <ModalButton wide className="btn btn-brand" title="Add group" label={<><Plus size={16} aria-hidden />Add group</>}>{(close) => <Editor teams={teams} people={people} hours={hours} done={close} />}</ModalButton></div>
    <ul className="grid gap-4 lg:grid-cols-2">{teams.map((t) => <li key={t.id} className="card flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2"><div><h2>{t.name}</h2>{t.is_default && <span className="hint">Main group</span>}</div><div className="flex gap-1.5"><ModalButton wide title={`Edit ${t.name}`} label="Edit">{(close) => <Editor t={t} teams={teams} people={people} hours={hours} done={close} />}</ModalButton>{!t.is_default && <RunButton className="btn btn-danger" label="Delete group" confirm={`Delete ${t.name}? Its numbers and chats move to the main group.`} run={() => deleteTeam(t.id)}>Delete</RunButton>}</div></div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1"><dt className="text-muted">People</dt><dd>{t.members.map((id) => `${name(id)}${t.leads.includes(id) ? " (lead)" : ""}`).join(", ") || <strong className="text-bad">No one yet</strong>}</dd><dt className="text-muted">Numbers</dt><dd>{t.numbers.length ? t.numbers.map((n) => <span key={n} className="block">{n}</span>) : "None"}</dd><dt className="text-muted">Reply within</dt><dd>{t.first_reply_mins} min first, {t.next_reply_mins} min after, {t.clock === "always" ? "day and night" : "in working hours"}</dd><dt className="text-muted">If all miss it</dt><dd>{teams.find((x) => x.id === t.overflow_team_id)?.name ?? "Admins"}</dd></dl></li>)}</ul></>;
}
function Editor({ t, teams, people, hours, done }: { t?: T; teams: T[]; people: P[]; hours: string; done: () => void }) {
  const num = (n: string, l: string, v: number, d: string) => <label className="field"><span>{l}</span><input className="input" type="number" name={n} min={1} max={1440} required defaultValue={v} /><small>{d}</small></label>;
  return <Form action={saveTeam} submit="Save group" onDone={done}>
    <input type="hidden" name="id" value={t?.id ?? ""} />
    <label className="field"><span>Group name</span><input className="input" name="name" required maxLength={60} defaultValue={t?.name} placeholder="Sales" /></label>
    <fieldset><legend className="font-semibold">People</legend><p className="hint">A lead sees every chat and the results of this group.</p><ul className="mt-2 divide-y divide-line border-y border-line">{people.map((p) => <li key={p.id} className="group/p flex min-h-11 items-center justify-between gap-3"><label className="flex flex-1 items-center gap-2 py-2"><input type="checkbox" name="member" value={p.id} defaultChecked={t?.members.includes(p.id)} />{p.name}</label><label className="invisible flex items-center gap-2 py-2 text-muted group-has-[[name=member]:checked]/p:visible"><input type="checkbox" name="lead" value={p.id} defaultChecked={t?.leads.includes(p.id)} />Lead</label></li>)}</ul></fieldset>
    <div className="grid gap-3 sm:grid-cols-3">{num("first_reply_mins", "First reply (minutes)", t?.first_reply_mins ?? 10, "New customers")}{num("next_reply_mins", "Next replies (minutes)", t?.next_reply_mins ?? 15, "Ongoing chats")}{num("cover_mins", "Cover time (minutes)", t?.cover_mins ?? 5, "For each next person")}</div>
    <label className="field"><span>Clock runs</span><select className="input" name="clock" defaultValue={t?.clock ?? "hours"}><option value="hours">In working hours ({hours})</option><option value="always">Day and night</option></select></label>
    <label className="field"><span>If everyone here misses it</span><select className="input" name="overflow" defaultValue={t?.overflow_team_id ?? ""}><option value="">Go to the admins</option>{teams.filter((x) => x.id !== t?.id).map((x) => <option key={x.id} value={x.id}>Go to {x.name}, then the admins</option>)}</select></label>
    <label className="field"><span>Message when nobody is free</span><textarea className="input" name="holding_message" rows={2} maxLength={1000} defaultValue={t?.holding_message} placeholder="Sorry for the wait. We have your message and will reply soon." /><small>Sent once per wait. Leave empty to send nothing.</small></label>
    <label className="flex items-start gap-2"><input type="checkbox" name="prefer_online" className="mt-1.5" defaultChecked={t?.prefer_online ?? true} /><span>Skip people who are offline<span className="hint block">If a colleague is online, they get the chat straight away.</span></span></label>
    <label className="flex items-start gap-2"><input type="checkbox" name="sign_replies" className="mt-1.5" defaultChecked={t?.sign_replies} /><span>Sign replies with the owner&apos;s name<span className="hint block">Customers see &ldquo;Priya: …&rdquo; even when a colleague covers. Your team always sees who wrote it.</span></span></label>
    <label className="flex items-start gap-2"><input type="checkbox" name="ask_solved" className="mt-1.5" defaultChecked={t?.ask_solved} /><span>Ask &ldquo;Was this solved for you?&rdquo;<span className="hint block">Sent two minutes after someone who helped closes the chat, by day, at most once a week. &ldquo;No&rdquo; opens it again. You see the result per group, never per person.</span></span></label>
  </Form>;
}
