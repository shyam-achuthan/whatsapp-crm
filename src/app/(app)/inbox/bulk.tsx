"use client";
import { X } from "lucide-react";
import { closeChats, passChats } from "@/app/actions/desk";
import { Form, ModalButton } from "@/components/ui";

interface P { ids: string[]; waiting: number; groups: { id: string; name: string }[]; team: { id: string; name: string; available: boolean }[]; all: boolean; only: boolean; onAll: () => void; done: () => void }
/** Takes the place of the filters while chats are being chosen. */
export function BulkBar({ ids, waiting, groups, team, all, only, onAll, done }: P) {
  const n = ids.length, chats = `${n} ${n === 1 ? "chat" : "chats"}`, hidden = ids.map((id) => <input key={id} type="hidden" name="chat" value={id} />), people = team.filter((t) => t.available);
  return <div className="arrive flex flex-col gap-3" role="group" aria-label="Chosen chats">
    <div className="flex items-center justify-between"><p aria-live="polite" className="font-semibold tabular-nums">{n ? `${chats} chosen` : "Choose chats"}</p><span className="flex items-center"><button type="button" className="btn" onClick={onAll}>{all ? "Clear" : only ? "Choose mine" : "Choose all"}</button><button type="button" className="icon-btn ml-1" aria-label="Stop choosing" onClick={done}><X size={18} /></button></span></div>
    {/* Always here, so the list doesn't move under the pointer after the first tick. */}
    <div className="flex gap-2">{!n ? <><button type="button" className="btn flex-1 justify-center" disabled>Hand over</button><button type="button" className="btn flex-1 justify-center" disabled>Close</button></> : <>
      <ModalButton className="btn btn-brand flex-1 justify-center" label="Hand over" title={`Hand over ${chats}`}>{(close) => <Form action={passChats} submit={`Hand over ${chats}`} onDone={() => { close(); done(); }}>{hidden}
        <label className="field"><span>Who takes over?</span><select className="input" name="to" required defaultValue={groups[0] ? `team:${groups[0].id}` : ""}><optgroup label="Share among whoever is free in">{groups.map((g) => <option key={g.id} value={`team:${g.id}`}>{g.name}</option>)}</optgroup><optgroup label="People available now">{people.map((x) => <option key={x.id} value={`user:${x.id}`}>{x.name}</option>)}</optgroup></select><small>Customers aren&apos;t told, and keep their promised reply time.</small></label>
        <label className="flex gap-2"><input type="checkbox" name="transfer" className="mt-1" /><span>Make them the owner too<span className="hint block">For someone who left, or a change of accounts. Otherwise they only cover.</span></span></label>
        <label className="field"><span>Note for the team</span><textarea className="input" name="note" rows={2} maxLength={1000} placeholder="Added to every chat" /></label></Form>}</ModalButton>
      <ModalButton className="btn flex-1 justify-center" label="Close" title={`Close ${chats}`}>{(close) => <Form action={closeChats} submit={`Close ${n > waiting ? "chats" : chats}`} onDone={() => { close(); done(); }}>{hidden}
        <p className="text-muted">Nothing is sent to the customers. A chat opens again when they write. Messages someone already scheduled still go out.</p>
        {waiting > 0 && <label className="flex gap-2"><input type="checkbox" name="waiting" className="mt-1" required={waiting === n} /><span>Also close the {waiting} where the customer is still waiting<span className="hint block">They won&apos;t get an answer. Late ones count as missed in the results. Leave this off to keep them open.</span></span></label>}</Form>}</ModalButton></>}</div>
  </div>;
}
