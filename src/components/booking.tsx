"use client";
import { useState } from "react";
import { cancelBooking, makeBooking, moveBooking } from "@/app/actions/bookings";
import { Form } from "@/components/ui";
const iso = (v: string) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : "");
const LABEL: Record<string, string> = { waiting: "Not confirmed", confirmed: "Confirmed", change: "Wants a change", cancelled: "Cancelled", done: "Came", no_show: "Didn't come" };
export const StatusTag = ({ status, kind }: { status: string; kind: string }) => <span className={`tag h-fit ${status === "confirmed" || status === "done" ? "text-good" : status === "change" || status === "no_show" ? "text-bad" : ""}`}>{kind === "order" && status === "done" ? "Sent" : LABEL[status]}</span>;
export function BookForm({ conversation, team, me, canTell, done }: { conversation: string; team: { id: string; name: string }[]; me: string; canTell: boolean; done: () => void }) {
  const [kind, setKind] = useState("visit"), [at, setAt] = useState("");
  return <Form action={makeBooking} submit={kind === "visit" ? "Book visit" : "Add order"} onDone={done}>
    <input type="hidden" name="conversation" value={conversation} /><input type="hidden" name="at" value={iso(at)} />
    <fieldset className="grid grid-cols-2 gap-2"><legend className="sr-only">What is it?</legend>{[["visit", "Visit or appointment"], ["order", "Order to confirm"]].map(([v, l]) => <label key={v} className="choice"><input type="radio" name="kind" value={v} checked={kind === v} onChange={() => setKind(v)} />{l}</label>)}</fieldset>
    <label className="field"><span>{kind === "visit" ? "What for" : "Order"}</span><input className="input" name="title" required maxLength={120} autoFocus placeholder={kind === "visit" ? "Site visit" : "Order 1042"} /><small>The customer sees this, so leave out anything private.</small></label>
    {kind === "visit" ? <>
      <label className="field"><span>Date and time</span><input className="input" type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} /></label>
      <label className="field"><span>Place</span><input className="input" name="detail" maxLength={200} placeholder="Optional" /></label>
      <label className="field"><span>With</span><select className="input" name="user" defaultValue={team.some((t) => t.id === me) ? me : ""}><option value="">No one in particular</option>{team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
    </> : <><label className="field"><span>Amount</span><input className="input" name="value" inputMode="decimal" required /></label><label className="field"><span>Delivery address</span><input className="input" name="detail" maxLength={200} placeholder="Optional. Only your team sees this" /></label></>}
    {canTell ? <label className="flex items-start gap-2"><input type="checkbox" name="tell" className="mt-1.5" defaultChecked /><span>Message the customer now<span className="hint block">{kind === "visit" ? "They're asked to confirm the day before, and reminded 2 hours before." : "They can tap Confirm, Change or Cancel."}</span></span></label> : <p className="hint">Their reply window is closed, so your approved template will be used.</p>}
  </Form>;
}
export function CancelForm({ id, kind, here, done }: { id: string; kind: string; /** Pressed in the chat, so it answers what they wrote. */ here?: boolean; done: () => void }) {
  return <Form action={cancelBooking} submit={`Cancel ${kind}`} onDone={done}>{here && <input type="hidden" name="here" value="1" />}<input type="hidden" name="id" value={id} /><label className="flex items-start gap-2"><input type="checkbox" name="tell" className="mt-1.5" defaultChecked /><span>Tell the customer<span className="hint block">Sent between 9:00 and 20:00, if they wrote in the last 24 hours. Otherwise it goes on the call list.</span></span></label></Form>;
}
export function MoveForm({ id, at, who, team, here, done }: { here?: boolean; id: string; at: Date | null; who: string | null; team: { id: string; name: string }[]; done: () => void }) {
  const d = at ? new Date(at) : new Date(), local = new Date(+d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16), [v, set] = useState(local);
  // As it was when the form opened. The page refreshes by itself, and a colleague's change must not look like the starting point.
  const [was] = useState({ at: local, who: who ?? "" });
  return <Form action={moveBooking} submit="Save" onDone={done}>{here && <input type="hidden" name="here" value="1" />}<input type="hidden" name="id" value={id} /><input type="hidden" name="at" value={iso(v)} /><input type="hidden" name="was_at" value={iso(was.at)} /><input type="hidden" name="was_user" value={was.who} /><label className="field"><span>Date and time</span><input className="input" type="datetime-local" required value={v} onChange={(e) => set(e.target.value)} /><small>With a new time, reminders for the old one are dropped.</small></label><label className="field"><span>With</span><select className="input" name="user" defaultValue={was.who}><option value="">No one in particular</option>{team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select><small>Both people are told.</small></label><label className={`flex items-start gap-2 ${v === was.at ? "opacity-60" : ""}`}><input type="checkbox" name="tell" className="mt-1.5" defaultChecked /><span>Tell the customer about a new time<span className="hint block">At night they're told at 9:00. If you leave this off, they only hear the day before the new time.</span></span></label></Form>;
}
