"use client";
import { useState } from "react";
import { finishShift } from "@/app/actions/desk";
import { Form, ModalButton } from "@/components/ui";
interface P { chats: { id: string; name: string; preview: string; waiting: boolean }[]; people: { id: string; name: string }[]; groups: { id: string; name: string }[] }
export const FinishShift = (p: P) => <ModalButton label="Finish shift" title="Finish your shift" wide>{(close) => <Shift {...p} close={close} />}</ModalButton>;
function Shift({ chats, people, groups, close }: P & { close: () => void }) {
  const [on, setOn] = useState(() => new Set(chats.filter((c) => c.waiting).map((c) => c.id)));
  const flip = (id: string) => setOn((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  return <Form action={finishShift} submit={on.size ? `Pass on ${on.size} and go Away` : "Go Away"} onDone={close}>
    {chats.length ? <><p className="text-muted">Choose the chats someone should pick up now. The rest stay yours, and a colleague covers if the customer writes.</p>
      <ul className="max-h-[45dvh] divide-y divide-line overflow-y-auto border-y border-line">{chats.map((c) => <li key={c.id} className="py-2"><label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="chat" value={c.id} checked={on.has(c.id)} onChange={() => flip(c.id)} /><span className="min-w-0 flex-1"><strong className="block truncate">{c.name}</strong><span className="block truncate text-muted">{c.preview}</span></span>{c.waiting && <span className="tag">Waiting</span>}</label>
        {on.has(c.id) && <input className="input mt-1 mb-1" name={`note:${c.id}`} maxLength={1000} aria-label={`Note about ${c.name}`} placeholder="What they need, and what you promised" />}</li>)}</ul>
      {on.size > 0 && <label className="field"><span>Who takes over?</span><select className="input" name="to" required defaultValue={groups[0] ? `team:${groups[0].id}` : ""}><optgroup label="Whoever is free in">{groups.map((g) => <option key={g.id} value={`team:${g.id}`}>{g.name}</option>)}</optgroup><optgroup label="People available now">{people.map((x) => <option key={x.id} value={`user:${x.id}`}>{x.name}</option>)}</optgroup></select></label>}</>
      : <p className="text-muted">You have no open chats. New ones go to your colleagues until you&apos;re Available again.</p>}</Form>;
}
