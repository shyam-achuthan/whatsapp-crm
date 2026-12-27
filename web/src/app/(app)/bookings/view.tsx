"use client";
import { MessageCircle, Phone } from "lucide-react";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { markBooking, noAnswer, onMyWay, orderStopped, toldThem } from "@/app/actions/bookings";
import { contactName, money } from "@/components/bits";
import { CancelForm, MoveForm, StatusTag } from "@/components/booking";
import { LocalTime, ModalButton, PickThen, RunButton, usePointer } from "@/components/ui";
export interface BookingRow { id: string; kind: "visit" | "order"; title: string; detail: string; at: Date | null; value: string | null; status: string; stop: boolean; tell: boolean; calls: number; asked_at: Date | null; ask_at: Date | null; conversation_id: string | null; problem: string | null; name: string; username: string | null; wa_id: string | null; with: string | null; user_id: string | null; day: string | null; near: string | null; past: boolean | null; leaving: boolean | null }
const why = (r: BookingRow) => r.stop ? "The customer cancelled. Stop it in your shop" : r.tell ? "You cancelled this. The customer doesn't know yet" : r.past ? "Did they come?" : r.status === "change" ? "Wants a change" : r.problem ?? "Hasn't answered";
const heading = (r: BookingRow) => r.near ?? new Date(r.day + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
/** A day and a person, for whoever answers "can someone come on Thursday?". */
export function Narrow({ view, who, day, me, team }: { view: string; who: string; day: string; me: string; team: { id: string; name: string }[] }) {
  const router = useRouter(), go = (o: { who?: string; day?: string }) => { const w = o.who ?? who, d = o.day ?? day; router.push(`/bookings?${new URLSearchParams({ v: view, ...(w && { who: w }), ...(d && { day: d }) })}`); };
  const [d, setD] = useState(day), [pointer, watch] = usePointer();
  useEffect(() => setD(day), [day]);
  return <div className="mb-6 grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
    <div className="field min-w-0 sm:min-w-44"><span aria-hidden>With</span><PickThen quick submit="Show" label="With" className="min-w-0" value={who} onPick={(v) => go({ who: v })}><option value="">Everyone</option><option value={me}>Me</option>{team.filter((t) => t.id !== me).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}<option value="none">No one yet</option></PickThen></div>
    {view === "visits" && <form className="flex min-w-0 items-end gap-2" onSubmit={(e) => { e.preventDefault(); go({ day: d }); }}><label className="field min-w-0 flex-1"><span>Day</span><input className="input" type="date" value={d} {...watch} onChange={(e) => { const v = e.target.value; setD(v); if (pointer.current && (!v || v > "2000")) go({ day: v }); }} /></label>{d !== day && <button className="btn btn-brand">Show</button>}</form>}
    {(who || day) && <button type="button" className="btn" onClick={() => go({ who: "", day: "" })}>Show all</button>}</div>;
}
export function Bookings({ rows, view, currency, team }: { team: { id: string; name: string }[]; rows: BookingRow[]; view: string; currency: string }) {
  const groups = view === "visits" ? [...new Set(rows.map((r) => r.day))].map((d) => rows.filter((r) => r.day === d)) : [rows];
  return <div className="flex flex-col gap-8">{groups.map((g) => <section key={g[0].day ?? "all"}>{view === "visits" && <h2 className="mb-2">{heading(g[0])} <span className="hint font-normal">{g.length} {g.length === 1 ? "visit" : "visits"}</span></h2>}
    <ul className="stagger divide-y divide-line border-y border-line">{g.map((r) => <li key={r.id} className="grid items-center gap-x-5 gap-y-2 py-3 md:grid-cols-[7.5rem_1fr_auto]">
      <div className="tabular-nums">{r.at ? <><span className="block text-lg font-semibold"><LocalTime at={r.at} mode="time" /></span>{view === "todo" && <span className="hint"><LocalTime at={r.at} mode="date" /></span>}</> : <span className="block text-lg font-semibold">{r.value === null ? "" : money(r.value, currency)}</span>}</div>
      <div className="min-w-0"><p className="flex flex-wrap items-center gap-x-2"><strong className="truncate">{contactName(r)}</strong><StatusTag kind={r.kind} status={r.status} /></p><p className="text-muted">{[r.title, r.detail, r.with && `with ${r.with}`].filter(Boolean).join(", ")}</p>{view === "todo" ? <p className={`font-medium ${r.past && !r.tell ? "" : "text-bad"}`}>{why(r)}{r.calls > 0 && `. Called ${r.calls === 1 ? "once" : `${r.calls} times`}`}</p> : r.status === "waiting" && !r.asked_at && r.ask_at ? <p className="hint">Will be asked <LocalTime at={r.ask_at} mode="full" /></p> : r.problem && <p className="text-bad">{r.problem}</p>}</div>
      <div className="flex flex-wrap items-center gap-1.5 md:justify-end">
        {r.leaving && <RunButton className="btn" run={() => onMyWay(r.id)}>On the way</RunButton>}
        {r.stop ? <RunButton className="btn btn-brand" run={() => orderStopped(r.id)}>I stopped it</RunButton> : r.tell ? <>{r.wa_id && !r.wa_id.includes("•") && <a className="btn" href={`tel:+${r.wa_id}`}><Phone size={16} aria-hidden />Call</a>}<RunButton run={() => noAnswer(r.id)}>No answer</RunButton><RunButton className="btn btn-brand" run={() => toldThem(r.id)}>They know</RunButton></> : r.past ? <><RunButton run={() => markBooking(r.id, "done")}>Came</RunButton><RunButton run={() => markBooking(r.id, "no_show")}>Didn&apos;t come</RunButton></> : <>
          {view === "todo" && r.wa_id && !r.wa_id.includes("•") && <a className="btn" href={`tel:+${r.wa_id}`}><Phone size={16} aria-hidden />Call</a>}
          {["waiting", "change"].includes(r.status) && <RunButton run={() => markBooking(r.id, "confirmed")}>Confirm</RunButton>}
          {view === "todo" && <RunButton run={() => noAnswer(r.id)}>No answer</RunButton>}
          {r.kind === "order" && r.status === "confirmed" && <RunButton run={() => markBooking(r.id, "done")}>Mark sent</RunButton>}
          {r.kind === "visit" && <ModalButton label="Change" title={`Change ${r.title}`}>{(close) => <MoveForm id={r.id} at={r.at} who={r.user_id} team={team} done={close} />}</ModalButton>}
          {!["cancelled", "done"].includes(r.status) && <ModalButton className="btn btn-danger" label="Cancel" title={`Cancel ${r.title} for ${contactName(r)}`}>{(close) => <CancelForm id={r.id} kind={r.kind} done={close} />}</ModalButton>}</>}
        {r.conversation_id && <Link className="icon-btn" aria-label={`Open chat with ${contactName(r)}`} href={`/inbox?c=${r.conversation_id}`}><MessageCircle size={18} /></Link>}
      </div></li>)}</ul></section>)}</div>;
}
