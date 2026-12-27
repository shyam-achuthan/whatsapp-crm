"use client";
import { ArrowDown, ArrowUp, CalendarClock, Check, Columns3, Download, Table2, MessageCircle, Plus, Search, Send, X } from "lucide-react";
import { ContactPicker } from "@/components/contact-picker";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useRef, useState } from "react";
import { askToPay, linkPerson, unlinkPerson, addPayment, dropPayment, saveBalanceDue, savePlan, saveRenewal, closeDeal, dealStory, deleteDeal, followedUp, moveDeal, saveDeal } from "@/app/actions/deals";
import { Avatar, contactName, money } from "@/components/bits";
import { celebrate } from "@/components/celebrate";
import { keyFor } from "@/components/keys";
import { Period } from "@/components/period";
import { spanText, viewUrl, type DealView, type Sort, type Span } from "@/lib/period";
import { Form, LocalTime, Modal, ModalButton, PickThen, RunButton, useRun } from "@/components/ui";

export interface Stage { id: string; name: string; kind: string; n: number; total: string }
export interface Deal {
  hit: boolean; added: string; closed: string | null;
  id: string; title: string; value: string; stage_id: string; owner_id: string | null; won_by: string | null; won_at: Date | null; lost_reason: string | null; follow_up_on: string | null; follow_up_note: string; renew_on: string | null; since_won: number | null; kind: string;
  name: string; wa_id: string | null; username: string | null; conversation_id: string | null; owner: string | null; winner: string | null; helpers: string[]; helper_names: string[]; late: boolean | null; today: boolean | null; quiet_days: number; balance_due_on: string | null; owing_late: boolean | null; received: string; ask: string; folk: number; plan: { on: string; amount: number }[];
}
type P = { id: string; name: string };
interface Person { id: string; name: string; wa_id: string | null; username: string | null; role: string; main: boolean; chat: string | null; own: string | null; own_title: string | null }
interface Story { people: Person[]; paid: { id: string; amount: string; on: string; note: string; by: string | null; mine: boolean }[]; worked: { id: string; name: string; n: number }[]; events: { id: string; kind: string; detail: string; at: Date; by: string | null }[] }
const LOST = ["Price", "No reply", "Chose someone else", "Not available", "Wrong time", "Not a real enquiry", "Other"];
const first = (n: string) => n.split(" ")[0];
const full = (d: string) => new Date(`${d}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const day = (d: string) => new Date(`${d}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

interface Sums { n: number; value: string; received: string; pages: number; per: number }
const BY = { added: "added", closed: "finished", due: "with a follow-up" };
export function Board({ v, span, sums, stages, deals, people, currency, focus, paused, me, admin, month, stuck }: { v: DealView; span: Span | null; sums: Sums; paused: boolean; stuck: number; stages: Stage[]; deals: Deal[]; people: P[]; currency: string; focus?: string; me: string; admin: boolean; month: { won: number; lost: number; value: string } }) {
  const [list, move] = useOptimistic(deals, (s, m: { id: string; stage: string }) => s.map((d) => (d.id === m.id ? { ...d, stage_id: m.stage } : d)));
  const [run] = useRun(), router = useRouter(), { who, q } = v, table = v.view === "table";
  // Stages that can't hold what was asked for would only be empty columns.
  const shown = stages.filter((s) => (who === "renewals" && !q ? s.kind === "won" : !span || v.by === "added" || (v.by === "closed" ? s.kind !== "open" : s.kind !== "lost")));
  const [edit, setEdit] = useState<string | "new" | null>(() => (deals.some((d) => d.id === focus) ? focus! : null));
  const [close, setClose] = useState<{ deal: Deal; stage: Stage } | null>(null);
  const [over, setOver] = useState("");
  const go = (id: string, stageId: string) => {
    const deal = list.find((d) => d.id === id), stage = stages.find((s) => s.id === stageId);
    if (!deal || !stage || deal.stage_id === stageId) return;
    if (stage.kind === "open") run(() => { move({ id, stage: stageId }); return moveDeal(id, stageId); });
    else { setEdit(null); setClose({ deal, stage }); }
  };
  const cur = deals.find((d) => d.id === edit);
  const count = (k?: string) => stages.filter((s) => !k || s.kind === k).reduce((a, s) => ({ n: a.n + s.n, total: a.total + Number(s.total) }), { n: 0, total: 0 });
  const all = count(), won = span ? count("won") : { n: month.won, total: Number(month.value) }, done = span ? won.n + count("lost").n : month.won + month.lost;
  const rate = done > 0 && (!span || v.by === "closed") ? `. ${Math.round((won.n / done) * 100)}% of finished deals` : "", when = span && `${v.by === "due" && who === "renewals" ? "with a next date" : BY[v.by]} ${spanText(span)}`;
  return (
    <div className="fill flex flex-col">
      <header className="flex flex-col gap-4 px-4 pt-6 pb-5 md:px-8">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3"><div><h1>Pipeline</h1><p className="mt-1 text-muted tabular-nums">{span ? <><strong className="text-ink">{all.n || "No"} {all.n === 1 ? "deal" : "deals"}</strong> {when}{all.n > 0 && `, worth ${money(all.total, currency)}. ${won.n} won, worth ${money(won.total, currency)}`}</> : <><strong className="text-ink">{won.n} won</strong> this month, worth {money(won.total, currency)}</>}{rate}</p></div>
          <div className="flex flex-wrap gap-2">{stuck > 0 && <Link className="btn" href={viewUrl({ ...v, view: "board", q: "" }, {}, "/pipeline/quiet")}>Needs a next step<span className="tag">{stuck}</span></Link>}
            {table && admin && sums.n > 0 && <a className="btn" href={viewUrl(v, {}, "/api/deals/export")} download><Download size={16} aria-hidden />Export {sums.n.toLocaleString("en")} to CSV</a>}
            <button className="btn btn-brand" onClick={() => setEdit("new")}><Plus size={16} aria-hidden />Add deal</button></div></div>
        <div className="flex flex-wrap gap-2">
          <nav aria-label="Show as" className="flex rounded-lg border border-line bg-sand p-0.5">{([["board", "Board", Columns3], ["table", "Table", Table2]] as const).map(([k, l, Icon]) => <Link key={k} href={viewUrl(v, { view: k })} aria-current={v.view === k ? "page" : undefined} className={`flex min-h-9 items-center gap-2 rounded-md px-3 font-semibold transition-colors ${v.view === k ? "bg-card shadow-sm" : "text-muted hover:text-ink"}`}><Icon size={16} aria-hidden />{l}</Link>)}</nav>
          <Period v={v} />
          <PickThen quick submit="Show" className="w-auto!" label="Whose deals" value={who} onPick={(x) => router.push(viewUrl(v, { who: x, q: "" }))}><option value="">Everyone&apos;s deals</option><option value="mine">My deals</option><option value="none">No owner</option><option value="renewals">Won, with a next date</option>{people.filter((p) => p.id !== me).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</PickThen>
          {table && <PickThen quick submit="Show" className="w-auto!" label="Stage" value={v.stage} onPick={(x) => router.push(viewUrl(v, { stage: x }))}><option value="">All stages</option>{stages.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.n})</option>)}</PickThen>}
          <form onSubmit={(e) => { e.preventDefault(); router.push(viewUrl(v, { q: String(new FormData(e.currentTarget).get("q")).trim(), who: "" })); }} className="relative w-full sm:w-56"><Search size={16} className="absolute top-3 left-3 text-muted" aria-hidden /><input key={q} className="input pl-9!" type="search" name="q" defaultValue={q} placeholder="Search all deals" aria-label="Search all deals" {...keyFor("find")} /></form></div></header>
      {q && <p role="status" className="px-4 pb-4 md:px-8">{paused ? "Too many searches by number. Wait a few minutes, or search by name." : `${all.n || "No"} ${all.n === 1 ? "deal" : "deals"} for “${q}”${when ? `, ${when}` : ", however old"}.`} <Link className="link" href={viewUrl(v, { q: "" })}>Clear the search</Link></p>}
      {table ? <Table {...{ v, sums, currency }} stages={stages} rows={list.filter((d) => d.hit)} open={setEdit} /> :
      <div className="flex flex-1 snap-x gap-3 overflow-x-auto scroll-px-4 px-4 pb-6 md:snap-none md:px-8">
        {shown.map((s) => {
          const own = list.filter((d) => d.stage_id === s.id);
          return <section key={s.id} aria-label={s.name} className={`flex w-72 max-w-96 shrink-0 grow snap-start flex-col rounded-xl p-2 transition-colors ${over === s.id ? "bg-[#eadfcb]" : "bg-sand"}`} onDragOver={(e) => { e.preventDefault(); setOver(s.id); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(""); }} onDrop={(e) => { e.preventDefault(); setOver(""); go(e.dataTransfer.getData("text/plain"), s.id); }}>
            <div className="flex items-baseline justify-between gap-2 px-2 pt-1.5 pb-3 tabular-nums"><h2>{s.name} <span className="font-normal text-muted">{s.n}</span></h2><span className="hint text-right">{money(s.total, currency)}{s.kind !== "open" && !q && !span && who !== "renewals" && " in 90 days"}</span></div>
            <ul className="flex flex-1 flex-col gap-2 overflow-y-auto">{own.map((d) => <Card key={d.id} d={d} currency={currency} open={() => setEdit(d.id)} />)}
              {!own.length && <li className="rounded-lg border border-dashed border-[#cdbb9f] px-3 py-6 text-center text-muted">{q || span ? "Nothing here matches" : s.kind === "won" ? (who === "renewals" ? "No won deal has a next date yet. Open one and choose when it comes round again." : "Drop a deal here when it's won") : "No deals"}</li>}
              {s.n > own.length && own.length > 0 && <li className="hint px-2 py-2 text-center">{s.n - own.length} more not shown. The newest and the longest left are here. {q ? "Search for more of the name to find the rest." : "Search to find the rest."}</li>}</ul></section>;
        })}
      </div>}
      <Modal open={edit === "new" || !!cur} onClose={() => setEdit(null)} title={cur ? cur.title : "Add deal"} wide>
        <Editor key={cur?.id ?? "new"} d={cur} {...{ stages, people, currency, me, admin }} done={() => setEdit(null)} go={(s) => cur && go(cur.id, s)} /></Modal>
      <Modal open={!!close} onClose={() => setClose(null)} title={close?.stage.kind === "won" ? "Deal won" : "Mark as lost"}>
        {close && <Closing key={close.deal.id} {...close} {...{ people, currency, me }} done={() => setClose(null)} />}</Modal>
    </div>
  );
}
const HEADS: [Sort, string, boolean?][] = [["title", "Deal"], ["stage", "Stage"], ["value", "Value", true], ["owner", "Owner"], ["winner", "Won by"], ["received", "Received", true], ["added", "Added"], ["due", "Follow-up"], ["closed", "Won or lost"]];
/** The same deals as rows, to compare, sort and take along. A row opens like a card. */
function Table({ v, sums, stages, rows, currency, open }: { v: DealView; sums: Sums; stages: Stage[]; rows: Deal[]; currency: string; open: (id: string) => void }) {
  const names = new Map(stages.map((s) => [s.id, s.name])), start = (v.page - 1) * sums.per, date = (d: string | null) => (d ? full(d) : ""), filtered = !!(v.q || v.when || v.who || v.stage);
  if (!sums.n) return <div className="px-4 pb-6 md:px-8"><div className="rounded-xl border border-dashed border-[#cdbb9f] px-6 py-10 text-center"><p className="font-semibold">{filtered ? "No deals match" : "No deals yet"}</p>{filtered && <Link className="link mt-1 inline-flex min-h-10 items-center" href={viewUrl({ ...v, who: "", q: "", when: "", by: "added", stage: "", sort: "added", down: true })}>Show all deals</Link>}</div></div>;
  return <div className="flex min-h-0 flex-1 flex-col px-4 pb-6 md:px-8">
    <section aria-label="Deals" tabIndex={0} className="deals min-h-0 overflow-auto rounded-xl border border-line bg-card"><table className="table whitespace-nowrap"><thead><tr>{HEADS.map(([k, l, num]) => { const on = v.sort === k, name = k === "due" && v.who === "renewals" ? "Next date" : l, Icon = v.down ? ArrowDown : ArrowUp;
      // Names start at A, amounts and dates at the largest and latest.
      return <th key={k} scope="col" aria-sort={on ? (v.down ? "descending" : "ascending") : undefined} className="py-0!"><Link href={viewUrl(v, { sort: k, down: on ? !v.down : !["title", "stage", "owner", "winner", "due"].includes(k) })} className={`flex min-h-11 items-center gap-1 hover:text-ink ${num ? "justify-end" : ""} ${on ? "text-ink" : ""}`}>{name}{on && <Icon size={14} aria-hidden />}</Link></th>; })}</tr></thead>
      <tbody className="tabular-nums">{rows.map((d) => <tr key={d.id} className="cursor-pointer transition-colors hover:bg-sand" onClick={() => { if (!getSelection()?.toString()) open(d.id); }}>
        <td><button type="button" className="block max-w-72 text-left max-md:max-w-32" onClick={(e) => { e.stopPropagation(); open(d.id); }}><span className="block truncate font-semibold">{d.title}</span>{contactName(d) !== d.title && <span className="hint block truncate">{contactName(d)}</span>}</button></td>
        <td>{names.get(d.stage_id)}</td><td className="text-right font-semibold">{money(d.value, currency)}</td><td className={d.owner ? "" : "text-muted"}>{d.owner ?? "No owner"}</td>
        <td>{d.kind !== "won" ? null : d.winner ? <span className="font-medium text-good">{d.winner}</span> : <span className="text-muted">Nobody credited</span>}{d.helper_names.length > 0 && <span className="hint block">with {d.helper_names.join(" and ")}</span>}</td>
        <td className="text-right">{Number(d.received) !== 0 && money(d.received, currency)}{owed(d) > 0 && (d.kind === "won" || Number(d.received) !== 0) && <span className={`hint block ${d.owing_late ? "font-medium text-bad!" : ""}`}>{money(owed(d), currency)} to come</span>}</td>
        <td>{date(d.added)}</td><td className={d.late && v.who !== "renewals" ? "font-medium text-bad" : ""}>{date(v.who === "renewals" ? d.renew_on : d.follow_up_on)}</td><td>{date(d.closed)}{d.kind === "lost" && <span className="hint block">{d.lost_reason ?? "No reason given"}</span>}</td></tr>)}</tbody>
      <tfoot className="font-semibold tabular-nums"><tr><td colSpan={2}>All {sums.n.toLocaleString("en")} {sums.n === 1 ? "deal" : "deals"}</td><td className="text-right">{money(sums.value, currency)}</td><td colSpan={2} /><td className="text-right">{money(sums.received, currency)}</td><td colSpan={3} /></tr></tfoot></table></section>
    {sums.pages > 1 && <nav aria-label="Pages" className="flex items-center justify-between gap-3 pt-4 tabular-nums"><span className="text-muted">{(start + 1).toLocaleString("en")} to {(start + rows.length).toLocaleString("en")} of {sums.n.toLocaleString("en")}</span><span className="flex gap-2">{v.page > 1 && <Link className="btn" href={viewUrl(v, { page: v.page - 1 })}>Previous</Link>}{v.page < sums.pages && <Link className="btn" href={viewUrl(v, { page: v.page + 1 })}>Next</Link>}</span></nav>}
  </div>;
}
function Card({ d, currency, open }: { d: Deal; currency: string; open: () => void }) {
  const stuck = d.kind === "open" && !d.follow_up_on && d.quiet_days >= 7;
  return (
    <li draggable onDragStart={(e) => { e.dataTransfer.setData("text/plain", d.id); e.dataTransfer.effectAllowed = "move"; }} className="deal group flex cursor-grab flex-col gap-2 rounded-lg border border-line bg-card p-3 active:cursor-grabbing">
      <div className="flex items-start justify-between gap-2"><button className="min-w-0 flex-1 text-left after:absolute after:inset-0" onClick={open}><span className="block truncate font-semibold">{d.title}</span>{contactName(d) !== d.title && <span className="hint block truncate">{contactName(d)}</span>}</button>
        <span className="font-semibold tabular-nums">{money(d.value, currency)}</span></div>
      {d.kind === "won" ? <p className={`flex items-center gap-1.5 ${d.winner ? "text-good" : "text-muted"}`}><Check size={15} strokeWidth={2.5} aria-hidden className="shrink-0" /><span className="min-w-0 text-[.85rem]"><strong>{d.winner ? `Won by ${d.winner}` : "Won, nobody credited"}</strong>{d.helper_names.length > 0 && <span className="block text-muted">Helped by {d.helper_names.join(" and ")}</span>}</span></p>
        : <div className="flex items-center gap-3"><span className="hint mr-auto flex min-w-0 items-center gap-1.5">{d.owner ? <><Avatar name={d.owner} size={20} /><span className="truncate">{first(d.owner)}</span></> : "No owner"}</span>
          {d.kind === "lost" ? <span className="hint truncate">{d.lost_reason ?? "No reason given"}</span> : d.follow_up_on ? <span className={`flex items-center gap-1 text-[.8rem] font-medium ${d.late ? "text-bad" : d.today ? "" : "text-muted"}`}><CalendarClock size={14} aria-hidden />{d.late ? `Late, ${day(d.follow_up_on)}` : d.today ? "Today" : day(d.follow_up_on)}</span> : stuck ? <span className="text-[.8rem] font-medium text-bad">Quiet for {d.quiet_days} days</span> : null}
          {d.conversation_id && <Link href={`/inbox?c=${d.conversation_id}`} aria-label={`Chat with ${contactName(d)}`} className="relative z-1 -m-2 rounded-lg p-2 text-muted hover:text-ink"><MessageCircle size={16} /></Link>}</div>}
      {d.kind === "won" && d.renew_on && <p className="text-[.85rem] text-muted tabular-nums">Next one opens {full(d.renew_on)}</p>}
      {owed(d) > 0 && (Number(d.received) !== 0 || d.balance_due_on) && <p className={`text-[.85rem] tabular-nums ${d.owing_late ? "font-medium text-bad" : "text-muted"}`}>{money(d.balance_due_on ? d.ask : owed(d), currency)} to collect{d.balance_due_on && ` by ${day(d.balance_due_on)}`}</p>}
    </li>
  );
}
const owed = (d: Deal) => (d.kind === "lost" ? 0 : Math.round((Number(d.value) - Number(d.received)) * 100) / 100);
/** Money the team received elsewhere, written down so nobody has to keep a second list. */
function Money({ d, s, currency }: { d: Deal; s: Story | null; currency: string }) {
  const [add, setAdd] = useState(false), [run, busy] = useRun(), left = owed(d), today = new Date().toLocaleDateString("en-CA");
  return <section className="mb-8"><h3 className="mb-3 font-semibold">Money received</h3>
    <dl className="grid grid-cols-2 gap-x-6 border-y border-line py-3 tabular-nums"><div><dt className="text-muted">Received</dt><dd className="text-lg font-semibold">{money(d.received, currency)}</dd></div>{Number(d.value) > 0 && <div><dt className="text-muted">{left < 0 ? "Over the value" : "Still to come"}</dt><dd className="text-lg font-semibold">{money(Math.abs(left), currency)}</dd></div>}</dl>
    {s && s.paid.length > 0 && <ul className="divide-y divide-line border-b border-line">{s.paid.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0"><strong className="tabular-nums">{money(p.amount, currency)}</strong>{p.note && <span className="ml-2">{p.note}</span>}<span className="hint block">{day(p.on)}{p.by && `, ${first(p.by)}`}</span></span>{p.mine && <RunButton label={`Remove ${money(p.amount, currency)}`} confirm="Remove this entry? The history keeps a line about it." run={() => dropPayment(p.id)}>Remove</RunButton>}</li>)}</ul>}
    {add ? <Form action={addPayment} submit="Record it" submitClass="btn" className="mt-3 flex flex-col gap-3" onDone={() => setAdd(false)}><input type="hidden" name="id" value={d.id} /><div className="grid grid-cols-2 gap-3"><label className="field"><span>Amount ({currency})</span><input className="input" name="amount" type="number" min="0.01" step="0.01" required autoFocus defaultValue={left > 0 ? left : ""} /></label><label className="field"><span>Date</span><input className="input" type="date" name="on" required defaultValue={today} /></label></div>
        <label className="field"><span>Type</span><select className="input" name="kind"><option value="in">Money received</option><option value="refund">Refund given</option></select></label><label className="field"><span>Note</span><input className="input" name="note" maxLength={200} placeholder="Deposit, UPI" /></label></Form>
      : <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="btn" onClick={() => setAdd(true)}><Plus size={16} aria-hidden />Add payment</button>{d.balance_due_on && left > 0 && s && s.people.length > 0 && <ModalButton label={<><Send size={16} aria-hidden />Ask for payment</>} title="Ask for payment">{(close) => <AskPay d={d} people={s.people} done={close} />}</ModalButton>}</div>}
    {d.plan.length > 0 && <div className="mt-5"><h4 className="mb-1 font-semibold">Payment plan</h4><Parts d={d} currency={currency} today={today} />
      <div className="mt-2 flex flex-wrap gap-2">{left > 0 && <ModalButton label="Change plan" title="Change the payment plan">{(close) => <PlanForm d={d} left={left} currency={currency} done={close} />}</ModalButton>}<button type="button" className="btn" disabled={busy} onClick={() => run(() => savePlan(d.id, []))}>Remove plan</button></div></div>}
    {left > 0 && !d.plan.length && <Form action={saveBalanceDue} submit="Set reminder" submitClass="btn" className="mt-4 flex flex-wrap items-end gap-2"><input type="hidden" name="id" value={d.id} /><label className="field"><span>Remind me to collect the rest on</span><input className="input w-44!" type="date" name="due" defaultValue={d.balance_due_on ?? ""} /></label></Form>}
    {d.kind === "won" && <Form action={saveRenewal} submit="Save" submitClass="btn" className="mt-4 flex flex-wrap items-end gap-2"><input type="hidden" name="id" value={d.id} /><label className="field"><span>Open the next deal on</span><input className="input w-44!" type="date" name="renew_on" defaultValue={d.renew_on ?? ""} /></label></Form>}
    {left > 0 && !d.plan.length && <div className="mt-3"><ModalButton label="Split into payments" title="Split into payments">{(close) => <PlanForm d={d} left={left} currency={currency} done={close} />}</ModalButton></div>}
  </section>;
}
/** The exact words first, then Send. */
function AskPay({ d, people, done }: { d: Deal; people: Person[]; done: () => void }) {
  const payer = people.find((p) => /pay|bill|finance|account/i.test(p.role)) ?? people[0], [to, setTo] = useState(payer.id), [r, setR] = useState<{ text?: string; before?: { at: Date; by: string | null; to: string } | null; error?: string } | null>(null), [run, busy] = useRun();
  useEffect(() => { let on = true; setR(null); void askToPay(d.id, to).then((x) => on && setR(x?.error ? { error: x.error } : x?.data)); return () => { on = false; }; }, [d.id, to]);
  return <div className="flex flex-col gap-4">{people.length > 1 && <label className="field"><span>To</span><select className="input" value={to} onChange={(e) => setTo(e.target.value)}>{people.map((p) => <option key={p.id} value={p.id}>{contactName(p)}{p.role && `, ${p.role}`}</option>)}</select></label>}
    <div aria-live="polite" className="min-h-24">{!r ? <p className="text-muted">Writing it…</p> : r.error ? <p className="rounded-lg bg-sand px-3 py-2">{r.error}</p> : <p className="rounded-xl bg-brand px-4 py-3 break-words whitespace-pre-wrap text-onbrand">{r.text}</p>}
      {r?.before && <p className="mt-3 font-medium">{r.before.by ? first(r.before.by) : "Someone"} already asked for {r.before.to} on <LocalTime at={r.before.at} mode="full" />.</p>}</div>
    <div className="flex justify-end"><button type="button" className="btn btn-brand" disabled={busy || !r?.text} onClick={() => run(() => askToPay(d.id, to, true, !!r?.before), done)}><Send size={16} aria-hidden />{r?.before ? "Send again" : "Send"}</button></div></div>;
}
/** Everyone the deal is about, each with their own chat. */
function People({ d, people }: { d: Deal; people: Person[] }) {
  return <section className="mt-8"><h3 className="mb-2 font-semibold">People</h3>
    <ul className="divide-y divide-line border-y border-line">{people.map((p) => <li key={p.id} className="flex items-center gap-2 py-2"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{contactName(p)}</span>{(p.main || p.role) && <span className="hint block truncate">{p.main ? "Main contact" : p.role}</span>}{p.own && <span className="hint block">Also has their own deal, <a className="link" href={`/pipeline?d=${p.own}`}>{p.own_title}</a></span>}</span>
      {p.chat && <Link href={`/inbox?c=${p.chat}`} className="icon-btn" aria-label={`Chat with ${contactName(p)}`}><MessageCircle size={16} /></Link>}
      {!p.main && <RunButton className="icon-btn" label={`Take ${contactName(p)} off the deal`} run={() => unlinkPerson(d.id, p.id)}><X size={16} aria-hidden /></RunButton>}</li>)}</ul>
    <div className="mt-3"><ModalButton label={<><Plus size={16} aria-hidden />Add person</>} title="Add someone to this deal">{(close) => <Form action={linkPerson} submit="Add" onDone={close}><input type="hidden" name="id" value={d.id} /><ContactPicker label="Who" /><label className="field"><span>Who are they? (optional)</span><input className="input" name="role" maxLength={40} list="roles" placeholder="Father, pays the bill" /><datalist id="roles">{["Pays the bill", "Parent", "Partner", "Planner", "Colleague"].map((x) => <option key={x} value={x} />)}</datalist></label>{d.owner_id && <label className="flex items-start gap-2"><input type="checkbox" name="follow" className="mt-1.5" /><span>Give their chat to the deal's owner too<span className="hint block">So both get answers from one person.</span></span></label>}</Form>}</ModalButton></div></section>;
}
const covered = (d: Deal) => { let had = Math.max(0, Number(d.received)); return d.plan.map((p) => { const got = Math.min(had, p.amount); had -= got; return { ...p, left: Math.round((p.amount - got) * 100) / 100, part: got > 0 }; }); };
/** Each part with how far it is covered. Money counts towards the earliest one first. */
function Parts({ d, currency, today }: { d: Deal; currency: string; today: string }) {
  const rows = covered(d), sum = d.plan.reduce((n, p) => n + p.amount, 0);
  return <><ul className="divide-y divide-line border-y border-line">{rows.map((p, i) => <li key={i} className="flex items-baseline justify-between gap-3 py-2 tabular-nums"><span>{full(p.on)}</span><span className="text-right"><strong className={p.left ? "" : "text-muted"}>{money(p.amount, currency)}</strong>
    <span className={`block text-[.8rem] ${p.left && p.on < today ? "font-medium text-bad" : p.left ? "text-muted" : "text-good"}`}>{!p.left ? "Received" : `${p.part ? `${money(p.left, currency)} left. ` : ""}${p.on < today ? "Late" : p.on === today ? "Due today" : "Not due yet"}`}</span></span></li>)}</ul>
    {Math.abs(sum - Number(d.value)) >= 0.01 && <p className="mt-2 text-bad">The plan adds up to {money(sum, currency)}, but the deal is {money(d.value, currency)}. Change the plan to match.</p>}</>;
}
const STEPS = [["month", "Every month"], ["14", "Every 2 weeks"], ["7", "Every week"]];
const later = (from: string, step: string, n: number) => {
  const [y, m, dd] = from.split("-").map(Number);
  // The 31st becomes the last day of a shorter month instead of slipping into the next one.
  const d = step === "month" ? new Date(Date.UTC(y, m - 1 + n, Math.min(dd, new Date(Date.UTC(y, m + n, 0)).getUTCDate()))) : new Date(Date.UTC(y, m - 1, dd + n * Number(step)));
  return d.toISOString().slice(0, 10);
};
function PlanForm({ d, left, currency, done }: { d: Deal; left: number; currency: string; done: () => void }) {
  const now = new Date().toLocaleDateString("en-CA"), split = (n: number, from: string, step: string) => { const each = Math.floor(left / n); return Array.from({ length: n }, (_, i) => ({ on: from ? later(from, step, i) : "", amount: String(i === n - 1 ? Math.round((left - each * (n - 1)) * 100) / 100 : each) })); };
  const [n, setN] = useState(d.plan.length ? Math.min(24, Math.max(2, covered(d).filter((p) => p.left).length)) : 3), [from, setFrom] = useState(now), [step, setStep] = useState("month"), [rows, setRows] = useState(() => (covered(d).some((p) => p.left) ? covered(d).filter((p) => p.left).map((p) => ({ on: p.on, amount: String(p.left) })) : split(3, now, "month"))), [run, busy] = useRun();
  const again = (a: number, b: string, c: string) => { setN(a); setFrom(b); setStep(c); setRows(split(a, b, c)); }, put = (i: number, p: Partial<{ on: string; amount: string }>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const sum = Math.round(rows.reduce((t, r) => t + (Number(r.amount) || 0), 0) * 100) / 100, off = Math.round((left - sum) * 100) / 100;
  return <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); run(() => savePlan(d.id, rows.map((r) => ({ on: r.on, amount: Number(r.amount) }))), done); }}>
    <p className="text-muted">Splits the <strong className="text-ink tabular-nums">{money(left, currency)}</strong> still to come. The deal&apos;s owner is reminded on each date.</p>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><label className="field"><span>Payments</span><select className="input" value={n} onChange={(e) => again(Number(e.target.value), from, step)}>{Array.from({ length: 23 }, (_, i) => i + 2).map((x) => <option key={x}>{x}</option>)}</select></label>
      <label className="field"><span>First on</span><input className="input" type="date" required value={from} onChange={(e) => again(n, e.target.value, step)} /></label>
      <label className="field"><span>Then</span><select className="input" value={step} onChange={(e) => again(n, from, e.target.value)}>{STEPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label></div>
    <ol className="max-h-72 divide-y divide-line overflow-y-auto border-y border-line">{rows.map((r, i) => <li key={i} className="grid grid-cols-[1.5rem_1fr_1fr] items-center gap-3 py-2"><span className="text-muted tabular-nums">{i + 1}</span><input className="input" type="date" required aria-label={`Date of payment ${i + 1}`} value={r.on} onChange={(e) => put(i, { on: e.target.value })} /><input className="input text-right tabular-nums" type="number" min="0.01" step="0.01" required aria-label={`Amount of payment ${i + 1}`} value={r.amount} onChange={(e) => put(i, { amount: e.target.value })} /></li>)}</ol>
    <div className="flex flex-wrap items-center justify-between gap-3"><p role="status" className={off ? "font-medium text-bad" : "text-muted"}>{off ? `${money(Math.abs(off), currency)} ${off > 0 ? "not planned yet" : "too much"}` : "Adds up"}</p>{off > 0 && rows.length < 36 && <button type="button" className="btn" onClick={() => setRows([...rows, { on: rows.length ? later(rows.at(-1)!.on || now, step, 1) : now, amount: String(off) }])}>Add {money(off, currency)}</button>}<button className="btn btn-brand" disabled={busy || !!off}>Save plan</button></div></form>;
}
const EVENT: Record<string, (e: Story["events"][0], cur: string) => string> = {
  payment: (e, c) => `Received ${money(e.detail, c)}`, refund: (e, c) => `Refunded ${money(e.detail, c)}`, payment_removed: (e, c) => `Took back an entry of ${money(e.detail, c)}`,
  created: () => "Added to the pipeline", moved: (e) => `Moved to ${e.detail}`, won: () => "Marked as won", lost: (e) => `Lost${e.detail ? `. ${e.detail}` : ""}`, reopened: (e) => `Reopened in ${e.detail}. Credit removed`,
  credit: (e) => (e.detail ? `Won by ${e.detail}` : "Credit removed"), owner: (e) => (e.detail ? `Owner is now ${e.detail}` : "Owner removed"), value: (e, c) => `Value set to ${money(e.detail, c)}`, renews: (e) => `The next deal opens on ${full(e.detail)}`, renewed: () => "The next deal was opened", person: (e) => `Added ${e.detail}`, person_off: (e) => `Took ${e.detail} off the deal`, asked: (e) => `Asked for ${e.detail}`, ask_failed: (e) => `Asked for ${e.detail}, but it wasn't delivered`, plan: (e) => (e.detail === "0" ? "Payment plan removed" : `Split into ${e.detail} ${e.detail === "1" ? "payment" : "payments"}`), follow_up: (e) => `Follow up on ${day(e.detail.slice(0, 10))}${e.detail.slice(10)}`, followed_up: () => "Followed up",
};
function useStory(id?: string, stamp = "") {
  const [s, set] = useState<Story | null>(null);
  useEffect(() => { let on = true; if (id) dealStory(id).then((r) => on && set(r?.data ?? { people: [], worked: [], events: [], paid: [] })); return () => { on = false; }; }, [id, stamp]);
  return s;
}
function Credit({ people: here, winner, helpers, left = "" }: { people: P[]; winner: string; helpers: string[]; /** Who won it, when they have left since. */ left?: string | null }) {
  // Someone who has left keeps their credit until an admin changes it.
  const people = winner && !here.some((p) => p.id === winner) ? [...here, { id: winner, name: `${left || "Someone"} (left)` }] : here, gone = helpers.filter((h) => h !== winner && !here.some((p) => p.id === h));
  const [w, set] = useState(winner);
  return <><label className="field"><span>Who converted it?</span><select className="input" name="won_by" value={w} onChange={(e) => set(e.target.value)}><option value="">Nobody in particular</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
    {gone.map((h) => <input key={h} type="hidden" name="helper" value={h} />)}<fieldset><legend className="font-semibold">Who helped?</legend><div className="flex flex-wrap gap-x-4">{people.filter((p) => p.id !== w).map((p) => <label key={p.id} className="flex min-h-10 items-center gap-1.5"><input type="checkbox" name="helper" value={p.id} defaultChecked={helpers.includes(p.id)} />{p.name}</label>)}</div></fieldset></>;
}
function Closing({ deal, stage, people, currency, me, done }: { deal: Deal; stage: Stage; people: P[]; currency: string; me: string; done: () => void }) {
  const s = useStory(deal.id), next = useRef<HTMLInputElement>(null), gap = deal.since_won ?? 0, soon = new Date(Date.now() + gap * 86_400_000).toLocaleDateString("en-CA");
  if (stage.kind === "lost") return <Form action={closeDeal} submit="Mark as lost" onDone={done}><input type="hidden" name="id" value={deal.id} /><input type="hidden" name="stage" value={stage.id} />
    <fieldset className="grid grid-cols-2 gap-2"><legend className="mb-2 font-semibold">Why was {deal.title} lost?</legend>{LOST.map((r) => <label key={r} className="choice"><input type="radio" name="reason" value={r} required />{r}</label>)}</fieldset>
    <label className="field"><span>Anything to remember? (optional)</span><input className="input" name="note" maxLength={300} /></label></Form>;
  if (!s) return <p className="py-10 text-center text-muted">Checking who worked on this…</p>;
  // Only people still here can get new credit.
  const here = (id: string | null) => !!id && people.some((p) => p.id === id), owner = here(deal.owner_id) ? deal.owner_id! : "", worked = s.worked.map((w) => w.id).filter(here), winner = worked.includes(me) ? me : owner || worked[0] || "";
  return <Form action={closeDeal} submit="Confirm the win" onDone={() => { celebrate(); done(); }}><input type="hidden" name="id" value={deal.id} /><input type="hidden" name="stage" value={stage.id} />
    <label className="field"><span>Final value ({currency})</span><input className="input text-lg font-semibold tabular-nums" name="value" type="number" min={0} step="0.01" defaultValue={Number(deal.value)} /></label>
    <Credit people={people} winner={winner} helpers={[...worked, ...(owner ? [owner] : [])]} />
    <p className="hint">{s.worked.length ? `Replied to this customer in the last 30 days: ${s.worked.map((w) => `${first(w.name)} (${w.n})`).join(", ")}.` : "Nobody on the team has replied to this customer in the last 30 days."} After this, only an admin can change who gets credit.</p>
    {deal.follow_up_on && !deal.late && <label className="flex items-start gap-3"><input type="checkbox" name="keep" value="1" defaultChecked className="mt-1.5" /><span><span className="block font-medium">Keep the follow-up on {new Date(`${deal.follow_up_on}T12:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>{deal.follow_up_note && <span className="hint">{deal.follow_up_note}</span>}</span></label>}
    <label className="field"><span>Open the next deal on (optional)</span><input ref={next} className="input w-44!" type="date" name="renew_on" /><small>For repeat orders, renewals and services. It opens that day with the same owner.</small></label>
    {gap >= 3 && gap <= 400 && <button type="button" className="btn self-start" onClick={() => { if (next.current) next.current.value = soon; }}>Use {full(soon)}. They last bought {gap} days ago</button>}</Form>;
}
function Editor({ d, stages, people, currency, me, admin, done, go }: { d?: Deal; stages: Stage[]; people: P[]; currency: string; me: string; admin: boolean; done: () => void; go: (stage: string) => void }) {
  const s = useStory(d?.id, `${d?.received}${d?.folk}`), [was] = useState(() => ({ title: d?.title ?? "", value: d ? String(Number(d.value)) : "", owner: d?.owner_id ?? "", follow_up_on: d?.follow_up_on ?? "", follow_up_note: d?.follow_up_note ?? "", won_by: d?.won_by ?? "", helpers: (d?.helpers ?? []).filter((x) => x !== d?.won_by).sort().join() })), won = d?.kind === "won", locked = won && !admin;
  return <div className={d ? "grid gap-8 sm:grid-cols-[3fr_2fr]" : ""}>
    <div>{locked ? <dl className="grid grid-cols-[auto_1fr] content-start gap-x-6 gap-y-2"><dt className="text-muted">Value</dt><dd className="font-semibold">{money(d.value, currency)}</dd><dt className="text-muted">Won by</dt><dd>{d.winner ?? "Nobody credited yet"}</dd>{d.helper_names.length > 0 && <><dt className="text-muted">Helped by</dt><dd>{d.helper_names.join(" and ")}</dd></>}<dd className="hint col-span-2 mt-2">Won deals are locked. Ask an admin if something is wrong.</dd></dl>
      : <Form action={(p, f) => { if (d) f.set("was", JSON.stringify(was)); return saveDeal(p, f); }} submit="Save deal" onDone={done} footer={d && <RunButton className="btn btn-danger" label="Delete deal" confirm={`Delete "${d.title}"? Its history goes too. The contact and chat stay.`} run={async () => { const r = await deleteDeal(d.id); if (!r?.error) done(); return r; }}>Delete</RunButton>}>
        <input type="hidden" name="id" value={d?.id ?? ""} />
        {!d && <ContactPicker />}
        <label className="field"><span>Title</span><input className="input" name="title" required defaultValue={d?.title} placeholder="What they want" /></label>
        <div className="grid grid-cols-2 gap-3"><label className="field"><span>Value ({currency})</span><input className="input" name="value" type="number" min={0} step="0.01" defaultValue={d ? Number(d.value) : ""} placeholder="0" /></label>
          <label className="field"><span>Stage</span>{d ? <PickThen label="Stage" value={d.stage_id} submit="Move" onPick={go}>{stages.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</PickThen> : <select className="input" name="stage">{stages.filter((x) => x.kind === "open").map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</label></div>
        <label className="field"><span>Owner</span><select className="input" name="owner" defaultValue={d ? (d.owner_id ?? "") : me}><option value="">No owner</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        {won ? <Credit people={people} left={d.winner} winner={d.won_by ?? ""} helpers={d.helpers} /> : d?.kind !== "lost" && <div className="grid gap-3 sm:grid-cols-[auto_1fr]"><label className="field"><span>Follow up on</span><input className="input" type="date" name="follow_up_on" defaultValue={d?.follow_up_on ?? ""} /></label><label className="field"><span>What to do</span><input className="input" name="follow_up_note" maxLength={300} defaultValue={d?.follow_up_note} placeholder="Send the quote" /></label></div>}
      </Form>}
      {d && s && <People d={d} people={s.people} />}</div>
    {d && <section>{d.kind !== "lost" && <Money d={d} s={s} currency={currency} />}<h3 className="mb-3 font-semibold">History</h3>
      {d.follow_up_on && d.kind !== "lost" && <div className="mb-3"><RunButton run={() => followedUp(d.id)}><Check size={16} aria-hidden />Follow-up done</RunButton></div>}
      {!s ? <p className="text-muted">Loading…</p> : <ol className="timeline">{s.events.map((e) => <li key={e.id}>{(EVENT[e.kind] ?? (() => e.kind))(e, currency)}<span className="hint block">{e.by ?? "Automatic"} · <LocalTime at={e.at} mode="full" /></span></li>)}</ol>}
      {d.conversation_id && <Link className="btn mt-4" href={`/inbox?c=${d.conversation_id}`}><MessageCircle size={16} aria-hidden />Open chat</Link>}</section>}
  </div>;
}
