"use client";
import { PhoneAlerts } from "@/components/alerts";
import { canRecord, Listen, Recorder } from "@/components/recorder";
import { timeThere } from "@/lib/zones";
import { ArrowLeft, BellPlus, Bot, CalendarCheck, CalendarClock, Check, CheckCheck, CircleAlert, Clock, EllipsisVertical, FileText, FlaskConical, Info, Mic, Moon, Paperclip, Phone, Plus, Search, Send, Sparkles, StickyNote, Sun, X } from "lucide-react";
import { TemplateFile } from "@/components/template-file";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { catchUp, passOn, switchNumber } from "@/app/actions/desk";
import { saveQuickReply } from "@/app/actions/settings";
import { needsNoReply, needsReplyAfterAll, setReason, saveTranscript, recordCall, dropLater, markRead, sendReply, sendTemplate, setAi, setStatus, simulate } from "@/app/actions/inbox";
import { remindMe } from "@/app/actions/deals";
import { suggestJoin } from "@/app/actions/crm";
import { Join } from "@/components/join";
import { Avatar, contactName, money, OPT } from "@/components/bits";
import { Closing, Due } from "@/components/desk";
import { ContactForm } from "@/components/contact-fields";
import { BookForm, CancelForm, MoveForm, StatusTag } from "@/components/booking";
import { RunButton, Form, LocalTime, Modal, ModalButton, PickThen, Toggle, useRun, useToast } from "@/components/ui";
import type { Contact, Conversation, Message, PhoneLine, Template } from "@/lib/types";
import { around, fillVars, isHolding, WINDOW_MS, windowOpen } from "@/lib/util";
import type { Tool } from "@/lib/tools";
import { leaving, readDraft, saveDraft } from "@/components/drafts";
import { fit, MAX_FILES } from "@/components/photos";
import { BulkBar } from "./bulk";
import { LookUp } from "./lookup";
import { CloseNext, NextChat } from "./next";
import { keyFor, Shortcuts } from "@/components/keys";

interface OpenDeal { id: string; title: string; value: string; stage: string; kind: string; due: string | null; whose: string | null }
export interface Row { id: string; status: string; preview: string; unread: number; needs_human: boolean; promised: boolean; ai_on: boolean; last_message_at: Date; last_inbound_at: Date | null; name: string; username: string | null; wa_id: string | null; assignee: string | null; mine: boolean; owner: string | null; number: string; human: boolean; waiting_since: Date | null; target_at: Date | null; escalated_at: Date | null; hit: string | null; said: string | null; /** The broadcast they are answering. */ cast: string | null }
export interface Ev { id: string; kind: string; note: string; at: Date; from: string | null; to: string | null; by: string | null }
type Msg = Message & { author: string | null; behalf: string | null };
export interface LaterRow { id: string; body: string; send_at: Date; status: string; problem: string | null; template: string | null; variables: string[]; author: string | null }
interface Quick { id: string; shortcut: string; body: string; /** Its name, when it comes with one. */ file: string | null }
interface Props { /** Too many searches by number. */ paused?: boolean;
  reasons: string[];
  desk: boolean;
  admin: boolean; canBook: boolean; canRemind: boolean; missing: boolean;
  size: number; moreRows: boolean; rows: Row[]; open: { conv: Conversation; clock: { zone: string; guess: boolean } | null; contact: Contact; messages: Msg[]; events: Ev[]; others: { id: string; label: string; waiting: boolean }[]; kin: { id: string; name: string; waiting: Date | null; said: Date | null; by: string | null }[]; deals: OpenDeal[]; later: LaterRow[]; bookings: { id: string; title: string; kind: string; status: string; at: Date | null; user_id: string | null }[]; more: boolean; newer: boolean; mark: string | null; reason: string | null; repeats: { reason: string; n: number }[] } | null;
  filter: string; q: string; me: string; groups: { id: string; name: string }[]; numbers: PhoneLine[]; tools: Tool[]; team: { id: string; name: string; available: boolean; online: boolean }[]; templates: Template[]; quick: Quick[]; simulator: boolean; aiGlobal: boolean; currency: string;
}
const FILTERS = [["open", "Open"], ["waiting", "Needs a person"], ["mine", "Mine"], ["late", "Late"], ["closing", "Reply window closing"], ["casts", "Broadcast replies"], ["unassigned", "Unassigned"], ["failed", "Not delivered"], ["closed", "Closed"]];

export function InboxView(p: Props) {
  const router = useRouter();
  const { open } = p;
  const [sim, setSim] = useState(false);
  const [info, setInfo] = useState(false);
  const [pick, setPick] = useState<Set<string> | null>(null);
  // Only what is on screen can be chosen, so a chat that moved away is never changed unseen.
  const can = p.rows.filter((r) => r.status === "open"), own = p.admin ? can : can.filter((r) => r.mine), chosen = pick ? can.filter((r) => pick.has(r.id)) : [];
  const flip = (id: string) => setPick((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const href = (o: { c?: string; f?: string; m?: string | null; n?: number }) => `/inbox?${new URLSearchParams({ f: o.f ?? p.filter, ...(p.q && { q: p.q }), ...((o.n ?? (o.f ? 100 : p.size)) > 100 && { n: String(o.n ?? p.size) }), ...(o.c && { c: o.c }), ...(o.m && { m: o.m }) })}`;
  return (
    <div className={`fill flex ${open ? "chat-open" : ""}`}><Shortcuts />
      <section aria-label="Chats" className={`${open ? "hidden lg:flex" : "flex"} w-full flex-col border-r border-line lg:w-80 lg:shrink-0`}>
        {pick ? <div className="border-b border-line p-3"><BulkBar only={!p.admin} ids={chosen.slice(0, 200).map((r) => r.id)} waiting={chosen.slice(0, 200).filter((r) => r.human && (r.waiting_since || r.needs_human)).length} groups={p.groups} team={p.team} all={chosen.length > 0 && chosen.length >= Math.min(200, own.length)} onAll={() => setPick(chosen.length ? new Set() : new Set(own.slice(0, 200).map((r) => r.id)))} done={() => setPick(null)} /></div> : <div className="flex flex-col gap-3 border-b border-line p-3">
          <div className="flex items-center justify-between"><h1 className="text-xl!">Inbox</h1><div className="flex gap-1.5">{p.simulator && <button className="btn" onClick={() => setSim(true)}><FlaskConical size={16} aria-hidden />Simulate</button>}<NextChat from={open?.conv.id} /></div></div>
          <PhoneAlerts />
          <form className="relative" onSubmit={(e) => { e.preventDefault(); const q = String(new FormData(e.currentTarget).get("q")); router.push(`/inbox?${new URLSearchParams({ f: p.filter, ...(q && { q }) })}`); }}>
            <Search size={16} className="absolute top-3 left-3 text-muted" aria-hidden /><input className="input pl-9!" name="q" type="search" defaultValue={p.q} placeholder="Search names and messages" aria-label="Search chats" {...keyFor("find")} />
          </form>
          <div className="flex gap-2"><span className="min-w-0 flex-1"><PickThen quick submit="Show" className="min-w-0 flex-1" label="Show chats" value={p.filter} onPick={(v) => router.push(href({ f: v }))}>{FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</PickThen></span>
          {can.length > 1 && <button type="button" className="btn shrink-0" onClick={() => setPick(new Set())}>Select</button>}</div>
        </div>}
        <ul className="flex-1 overflow-y-auto">
          {p.rows.map((r) => (
            <li key={r.id} className={pick ? "relative" : ""}>{pick && r.status === "open" && <label className={`absolute inset-0 z-10 flex cursor-pointer items-center justify-end pr-3 transition-colors ${pick.has(r.id) ? "bg-brand/10" : "hover:bg-sand/40"}`}><input type="checkbox" className="size-5 accent-brand" checked={pick.has(r.id)} onChange={() => flip(r.id)} aria-label={`Choose ${contactName(r)}`} /></label>}<Link href={href({ c: r.id, m: r.hit })} tabIndex={pick ? -1 : undefined} scroll={false} aria-current={open?.conv.id === r.id ? "true" : undefined} className={`flex gap-3 border-b border-line py-3 pl-3 ${pick ? "pr-11" : "pr-3"} ${open?.conv.id === r.id ? "bg-sand" : "hover:bg-sand/50"}`}>
              <Avatar name={contactName(r).replace(/^[@+]/, "")} />
              <span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-2"><span className={`truncate ${r.unread ? "font-bold" : "font-semibold"}`}>{contactName(r)}</span><span className="hint shrink-0"><LocalTime at={r.last_message_at} /></span></span>
                <span className="flex items-center gap-2"><span className="flex-1 truncate text-muted">{r.said ? <Found text={r.said} q={p.q} /> : r.preview || "No messages yet"}</span>{r.unread > 0 && <span className="rounded-full bg-brand px-1.5 text-xs font-bold text-onbrand">{r.unread}<span className="sr-only"> unread</span></span>}</span>
                <span className="mt-1 flex flex-wrap gap-1.5">{r.human && r.waiting_since ? <Due at={r.target_at!} since={r.waiting_since} escalated={!!r.escalated_at} promised={r.promised} /> : r.needs_human && <span className="tag bg-ink! text-white">Needs a person</span>}{r.human && r.waiting_since && r.last_inbound_at && <Closing at={r.last_inbound_at} />}{r.assignee && <span className="tag">{r.owner ? `${r.assignee.split(" ")[0]} for ${r.owner.split(" ")[0]}` : r.assignee}</span>}{r.cast && <span className="tag max-w-40 truncate" title={`Reply to ${r.cast}`}>{r.cast}</span>}{p.numbers.length > 1 && <span className="hint">{r.number}</span>}{r.status === "closed" && p.filter !== "closed" && <span className="hint">Closed</span>}</span>
              </span></Link></li>
          ))}
          {p.moreRows && <li className="p-4 text-center">{p.size < 1000 ? <Link className="btn" scroll={false} href={href({ c: open?.conv.id, n: Math.min(1000, p.size + 100) })}>Show 100 more</Link> : <span className="hint">Showing the first 1,000. Search to find others.</span>}</li>}
          {!p.rows.length && <li className="px-6 py-12 text-center text-muted">{p.paused ? "Too many searches by number. Wait 15 minutes, or search by name." : p.q ? "No chats match your search." : p.filter === "open" ? (p.simulator ? "No open chats. Use Simulate to send a message as a customer." : "No open chats. New WhatsApp messages appear here.") : "Nothing here right now."}</li>}
        </ul>
      </section>
      {open ? <Thread key={open.conv.id} {...p} open={open} back={href({})} at={(m) => href({ c: open.conv.id, m })} onInfo={() => setInfo(!info)} info={info} /> : <div className="hidden flex-1 place-items-center text-muted lg:grid">{p.missing ? "That chat isn't available to you, or it was removed." : "Choose a chat to read it here."}</div>}
      <Modal open={sim} onClose={() => setSim(false)} title="Message as a customer">
        <p className="hint mb-4">Runs through the same steps as a real WhatsApp message: rules, AI and pipeline. Nothing is sent to anyone.</p>
        <Form action={simulate} submit="Send as customer" onDone={(r) => { setSim(false); router.push(`/inbox?c=${r.data}`); }}>
          <div className="grid gap-4 sm:grid-cols-2"><label className="field"><span>Name</span><input className="input" name="name" defaultValue={open?.contact.name ?? "Riya Sharma"} /></label><label className="field"><span>Phone</span><input className="input" name="phone" required defaultValue={open?.contact.wa_id?.replace(/.*•.*/, "") ?? "919800000001"} /></label></div>
          {p.numbers.length > 1 && <label className="field"><span>Writes to</span><select className="input" name="number" defaultValue={open?.conv.number_id ?? p.numbers[0].id}>{p.numbers.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</select></label>}
          <label className="field"><span>Message</span><textarea className="input" name="body" rows={3} required placeholder="Weekend pe delivery hai?" /></label>
        </Form>
      </Modal>
    </div>
  );
}

/** The part of a message that matched the search. */
function Found({ text, q }: { text: string; q: string }) {
  const flat = text.replace(/\s+/g, " "), i = flat.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return flat;
  return <>{i > 12 && "…"}{flat.slice(Math.max(0, i - 12), i)}<mark className="bg-transparent font-semibold text-ink underline decoration-brand decoration-2 underline-offset-3">{flat.slice(i, i + q.length)}</mark>{flat.slice(i + q.length, i + q.length + 80)}</>;
}
function Tick({ m }: { m: Msg }) {
  if (m.status === "failed" || m.status === "canceled") return <CircleAlert size={14} aria-label={m.status === "failed" ? "Failed" : "Not sent"} />;
  if (m.status === "queued" || m.status === "sending") return <Clock size={13} aria-label="Sending" />;
  if (m.status === "sent") return <Check size={15} aria-label="Sent" />;
  return m.status === "read" ? <span className="inline-flex items-center gap-0.5"><CheckCheck size={15} aria-hidden />Read</span> : <CheckCheck size={15} aria-label="Delivered" />;
}
const WHO: Record<string, string> = { ai: "AI", bot: "Automation", broadcast: "Broadcast", api: "API" };
/** Opens over the chat rather than in a new tab, so a shared screen takes it away when it locks. */
function Photo({ src, alt }: { src: string; alt: string }) {
  const [big, setBig] = useState(false);
  return <><button type="button" className="mb-1 block cursor-zoom-in" aria-label={`Enlarge: ${alt}`} onClick={() => setBig(true)}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={src} alt={alt} loading="lazy" className="max-h-64 rounded-lg" /></button>
    <Modal open={big} onClose={() => setBig(false)} title="Photo" wide>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={src} alt={alt} className="mx-auto max-h-[72dvh] rounded-lg" /></Modal></>;
}
/** What was said, typed by whoever listened, so nobody has to play it twice and search can find it. */
function Said({ m }: { m: Msg }) {
  const [edit, setEdit] = useState(false);
  if (!edit) return <div className="mt-1 max-w-xs">{m.transcript && <p>&quot;{m.transcript}&quot;</p>}<button type="button" className="min-h-10 font-medium underline underline-offset-3" onClick={() => setEdit(true)}>{m.transcript ? "Edit" : "Write what was said"}</button></div>;
  return <Form action={saveTranscript} submitClass="btn" className="mt-2 flex w-64 max-w-full flex-col gap-2" onDone={() => setEdit(false)}><input type="hidden" name="conversation" value={m.conversation_id} /><input type="hidden" name="message" value={m.id} />
    <textarea className="input" name="text" rows={3} maxLength={4000} defaultValue={m.transcript ?? ""} autoFocus aria-label="What was said" /></Form>;
}
/** Shares a good reply with the whole team. */
function KeepReply({ body }: { body: string }) {
  return <ModalButton className="ml-1 rounded px-1 underline-offset-3 opacity-0 transition-opacity group-hover:opacity-100 hover:underline focus-visible:opacity-100 [@media(hover:none)]:opacity-100" label="Save as quick reply" title="Save as quick reply">{(close) => <Form action={saveQuickReply} submit="Save for the team" onDone={close}><input type="hidden" name="fresh" value="1" />
    <label className="field"><span>Shortcut</span><input className="input" name="shortcut" required maxLength={30} placeholder="delivery" /><small>Type / and this word in any chat to use it.</small></label>
    <label className="field"><span>Reply</span><textarea className="input" name="body" rows={6} required maxLength={4000} defaultValue={body} /><small>Take out names and anything only this customer should know. Everyone on the team can use it.</small></label></Form>}</ModalButton>;
}
function Bubble({ m, marked }: { m: Msg; marked: boolean }) {
  const out = m.direction === "out", lead = m.direction === "note" && m.sender === "api", note = m.direction === "note" && !lead, bad = m.status === "failed" || m.status === "canceled";
  const src = `/api/media/${m.id}`;
  return (
    <li id={`m${m.seq}`} className={`group flex max-w-[85%] scroll-my-16 flex-col md:max-w-[70%] ${m.direction === "in" || lead ? "self-start" : "items-end self-end"}`}>
      <div className={`rounded-xl px-3.5 py-2 break-words ${marked ? "outline-3 outline-offset-3 outline-[#e0b35c]" : ""} whitespace-pre-wrap ${note ? "border border-dashed border-[#c9a85c] bg-[#fff5d6]" : out ? "bg-brand text-onbrand" : "border border-line bg-white"}`}>
        <span className="sr-only">{m.direction === "in" ? "Customer: " : note ? "Private note: " : lead ? "Enquiry: " : `${m.author ?? WHO[m.sender] ?? "Team"}: `}</span>
        {m.media_file && (m.media_mime?.startsWith("image/") ? /* eslint-disable-next-line @next/next/no-img-element */ <Photo src={src} alt={m.body || "Photo"} />
          : m.media_mime?.startsWith("audio/") ? <><audio controls src={src} className="max-w-full" /><Said m={m} /></> : m.media_mime?.startsWith("video/") ? <video controls src={src} className="mb-1 max-h-64 rounded-lg" />
          : <a href={src} className="flex items-center gap-2 font-semibold underline"><FileText size={18} aria-hidden />{m.media_name || "Download file"}</a>)}
        {!m.media_file && ["image", "video", "audio", "document"].includes(m.kind) && <span className="italic">{m.error ? `This ${m.kind} couldn't be downloaded, even after a day of trying. Ask them to send it again. ` : `Downloading ${m.kind}…`}</span>}
        {m.kind === "erased" ? <span className="italic">Deleted, because it was older than your business keeps chats</span> : m.kind === "unsupported" ? <span className="italic">This message type can&apos;t be shown here. Open WhatsApp on the phone to see it.</span> : m.body}
        {m.kind === "interactive" && <span className="mt-2 flex flex-wrap gap-1.5">{m.payload?.buttons?.map((b: string) => <span key={b} className="rounded-md border border-current/40 px-2 py-0.5 text-sm font-semibold">{b}</span>)}</span>}
      </div>
      <span className={`hint mt-0.5 flex flex-wrap items-center gap-x-1 px-1 ${out ? "justify-end" : ""}`}>{lead ? "Their enquiry · " : note ? `Private note by ${m.author ?? "team"} · ` : out ? `${m.author ?? WHO[m.sender] ?? "Team"}${m.behalf ? ` for ${m.behalf.split(" ")[0]}` : ""} · ` : ""}<LocalTime at={m.created_at} />{out && <Tick m={m} />}{out && m.sender === "agent" && m.kind === "text" && m.body.length > 20 && !bad && <KeepReply body={m.body} />}</span>
      {bad && m.error && <span className="px-1 text-sm font-medium text-bad">Not delivered: {m.error}</span>}
    </li>
  );
}

function eventText(e: Ev) {
  const to = e.to ?? "a former colleague", from = e.from ?? "The previous person";
  switch (e.kind) {
    case "assigned": return `Assigned to ${to}`;
    case "returned": return `Back with ${to}`;
    case "cover": return `${to} is covering. ${e.note}`;
    case "missed": return `${from} didn't reply in time. Moved to ${to}`;
    case "handover": return `${e.by ?? "Someone"} asked ${to} to cover`;
    case "transfer": return `${e.by ?? "Someone"} transferred this customer to ${to}`;
    case "escalated": return `Nobody in ${e.note} replied in time. Admins were alerted`;
    case "left": return `${from} left the team${e.to ? `. ${e.to} took over` : ""}`;
    case "promised": return `${e.by ?? "Someone"} promised an answer by `;
    case "switched": return `${e.by ?? "Someone"} continued this chat from ${e.note}`;
    case "lookup": return `${e.by ?? "AI"} used ${e.note}`;
    case "lookup_failed": return `${e.by ?? "AI"} tried ${e.note}, but it failed`;
    case "lead": return `New enquiry from ${e.note}`;
    case "called_answer": return `${e.by ?? "Someone"} marked the short reply below as the answer`;
    case "call_talked": return `${e.by ?? "Someone"} called and spoke to them`;
    case "call_none": return `${e.by ?? "Someone"} called, no answer`;
    case "call_wrong": return `${e.by ?? "Someone"} called, wrong number`;
    case "no_reply": return `${e.by ?? "Someone"} decided this needs no reply`;
    case "closed_waiting": return `${e.by ?? "Someone"} closed this chat while the customer was waiting`;
    case "booking_made": return `${e.by ?? "Automatic"} booked ${e.note}`;
    case "booking_moved": return `${e.by ?? "Someone"} moved ${e.note}`;
    case "joined": return `${e.by ?? "Someone"} joined this with another record of the same customer: ${e.note}`;
    case "booking_given": return `${e.by ?? "Someone"} changed who goes: ${e.note}`;
    case "booking_confirmed": return `${e.by ? `${e.by} marked as confirmed` : "Customer confirmed"}: ${e.note}`;
    case "booking_change": return `Customer wants to change: ${e.note}`;
    case "booking_cancelled": return `${e.by ? `${e.by} cancelled` : "Cancelled"}: ${e.note}`;
    case "booking_done": return `Completed: ${e.note}`;
    case "booking_no_show": return `Didn't come: ${e.note}`;
    default: return e.kind;
  }
}
/** Shown only when the customer's clock differs from the business's, so nobody calls or promises something at 3 in the morning. */
function TheirTime({ zone, guess }: { zone: string; guess: boolean }) {
  const [now, set] = useState<Date | null>(null);
  useEffect(() => { set(new Date()); const t = setInterval(() => set(new Date()), 20_000); return () => clearInterval(t); }, []);
  if (!now) return null;
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", hourCycle: "h23" }).format(now)), night = h < 9 || h >= 20;
  return <p className={`flex items-center gap-1 text-[.8rem] font-medium ${night ? "" : "text-muted"}`} title={zone.replace(/_/g, " ")}>{night ? <Moon size={13} aria-hidden /> : <Sun size={13} aria-hidden />}{guess ? "About " : ""}{timeThere(zone, now)} for them</p>;
}
function EventLine({ e, undo }: { e: Ev; /** The chat, while this can still be taken back. */ undo?: string }) {
  const note = ["handover", "transfer"].includes(e.kind) && e.note;
  return <li className="hint self-center text-center">{eventText(e)}{e.kind === "promised" && <LocalTime at={e.note} mode="full" />} · <LocalTime at={e.at} />{note && <span className="mt-1 block rounded-lg border border-dashed border-[#c9a85c] bg-[#fff5d6] px-3 py-1.5 text-left whitespace-pre-wrap text-ink">{note}</span>}{undo && <> · <RunButton className="link" run={() => needsReplyAfterAll(undo)}>Undo</RunButton></>}</li>;
}
function HandOver({ conv, team, groups, me, done }: { conv: Conversation; team: Props["team"]; groups: Props["groups"]; me: string; done: () => void }) {
  // Another group usually means it reached the wrong place, so the customer should stay there. Nobody has to notice the choice below.
  const [mode, setMode] = useState("cover");
  return <Form action={passOn} submit="Hand over" onDone={done}><input type="hidden" name="conversation" value={conv.id} />
    <label className="field"><span>To</span><select className="input" name="to" required defaultValue="" onChange={(e) => setMode(e.target.value.startsWith("team:") && e.target.value !== `team:${conv.team_id}` ? "transfer" : "cover")}><option value="" disabled>Choose a person or group</option><optgroup label="People">{team.filter((t) => t.id !== conv.assignee_id).map((t) => <option key={t.id} value={`user:${t.id}`} disabled={!t.available}>{t.name}{t.id === me ? " (you)" : ""}, {!t.available ? "away" : t.online ? "online" : "offline"}</option>)}</optgroup><optgroup label="Whoever is free in">{groups.map((g) => <option key={g.id} value={`team:${g.id}`}>{g.name}</option>)}</optgroup></select></label>
    <fieldset className="flex flex-col gap-2"><legend className="sr-only">Type of handover</legend>{[["cover", "Cover for now", "The customer still belongs to their current owner and returns to them later."], ["transfer", "Transfer the customer", "The new person becomes the owner from now on."]].map(([v, l, d]) => <label key={v} className="flex gap-3 rounded-lg border border-line p-3"><input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="mt-1.5" /><span><strong>{l}</strong><span className="block text-muted">{d}</span></span></label>)}</fieldset>
    <label className="field"><span>Note for them</span><textarea className="input" name="note" rows={3} maxLength={1000} placeholder="What the customer wants, and what you promised" /><small>Only your team sees this.</small></label></Form>;
}

function Thread({ reasons, desk, admin, canBook, canRemind, open, tools, me, groups, numbers, team, templates, quick, back, at, simulator, aiGlobal, currency, onInfo, info }: Props & { at: (m?: string | null) => string; open: NonNullable<Props["open"]>; back: string; onInfo: () => void; info: boolean }) {
  const side = useRef<HTMLElement>(null), infoButton = useRef<HTMLButtonElement>(null);
  // On a phone the details cover the chat, so the keyboard and screen readers shouldn't wander behind them.
  useEffect(() => {
    const el = side.current, small = matchMedia("(width < 48rem)"); if (!info || !el) return;
    const rest = [...(el.parentElement?.children ?? [])].filter((x) => x !== el) as HTMLElement[], set = () => rest.forEach((x) => { x.inert = small.matches; });
    set(); small.addEventListener("change", set); return () => { small.removeEventListener("change", set); rest.forEach((x) => { x.inert = false; }); };
  }, [info]);
  // On a phone the details cover the whole screen, so the keyboard and screen reader have to go there too.
  useEffect(() => { if (info && matchMedia("(width < 48rem)").matches) side.current?.querySelector("button")?.focus(); }, [info]);
  const { conv, contact, messages, deals, events, others, kin, bookings, later } = open;
  const router = useRouter();
  const [pass, setPass] = useState(false), [menu, setMenu] = useState(false);
  const line = numbers.find((n) => n.id === conv.number_id);
  const name = (id: string | null) => team.find((t) => t.id === id)?.name;
  const human = conv.needs_human || !conv.ai_on || !aiGlobal;
  // Events older than the first loaded message are left out, so the timeline stays in order.
  const from = open.more ? +new Date(messages[0].created_at) : 0;
  const feed = [...messages.map((m) => ({ at: +new Date(m.created_at), m, e: null as Ev | null })), ...events.map((e) => ({ at: +new Date(e.at), m: null as Msg | null, e }))].filter((x) => x.at >= from).sort((a, b) => a.at - b.at);
  const { mark, newer } = open;
  const [run, busy] = useRun();
  const end = useRef<HTMLDivElement>(null);
  const last = `${messages.at(-1)?.id}${events.at(-1)?.id}`;
  useEffect(() => { if (mark) document.getElementById(`m${mark}`)?.scrollIntoView({ block: "center" }); }, [mark]);
  useEffect(() => { if (!newer && !mark) void end.current?.scrollIntoView({ block: "end" }); }, [last, newer, mark]); // Braces matter: newer browsers return a promise here.
  // Pictures get their height late, and a phone keyboard takes half the screen. Someone at the newest messages stays there, someone reading older ones isn't moved.
  const box = useRef<HTMLDivElement>(null), held = useRef({ low: true, top: 0 });
  useEffect(() => {
    const b = box.current; if (!b) return;
    const keep = held.current; keep.low = !mark && !newer; keep.top = b.scrollTop;
    const moved = () => { const gap = b.scrollHeight - b.scrollTop - b.clientHeight; keep.low = gap < 48 || (keep.low && b.scrollTop >= keep.top); keep.top = b.scrollTop; };
    const sized = new ResizeObserver(() => { if (keep.low) b.scrollTop = b.scrollHeight; });
    b.addEventListener("scroll", moved, { passive: true }); sized.observe(b); if (b.firstElementChild) sized.observe(b.firstElementChild);
    return () => { b.removeEventListener("scroll", moved); sized.disconnect(); };
  }, [conv.id, mark, newer]);
  useEffect(() => { if (conv.unread) void markRead(conv.id); }, [conv.id, conv.unread]);
  // Read out only what arrives while this chat is open, never the whole history.
  const newest = messages.findLast((m) => m.direction === "in"), seen = useRef({ chat: "", seq: "" }), title = useRef<HTMLHeadingElement>(null);
  const [heard, setHeard] = useState("");
  useEffect(() => {
    const was = seen.current; seen.current = { chat: conv.id, seq: newest?.seq ?? "" };
    if (was.chat !== conv.id) { setHeard(""); title.current?.focus({ preventScroll: true }); return; }
    if (newest && !newer && Number(newest.seq) > Number(was.seq || 0)) setHeard(`${contactName(contact)}: ${newest.body || newest.kind}`);
  }, [conv.id, newest?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  const canType = windowOpen(conv.last_inbound_at);
  return (
    <>
      <section aria-label={`Chat with ${contactName(contact)}`} className="talk flex min-w-0 flex-1 flex-col">
        <p role="status" className="sr-only">{heard}</p>
        <header className="flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-line bg-card px-2 py-2 sm:gap-x-3 sm:px-3">
          <Link href={back} className="icon-btn lg:hidden" aria-label="Back to chats"><ArrowLeft size={20} /></Link>
          <span className="hidden sm:block"><Avatar name={contactName(contact).replace(/^[@+]/, "")} /></span>
          <div className="min-w-16 flex-1"><h2 ref={title} tabIndex={-1} className="truncate text-base! font-semibold! tracking-normal!">{contactName(contact)}</h2>{human && conv.waiting_since && <div className="mt-0.5 sm:hidden"><Due at={conv.target_at!} since={conv.waiting_since} escalated={!!conv.escalated_at} promised={conv.promised} /></div>}<div className={`hint truncate ${human && conv.waiting_since ? "hidden sm:block" : ""}`}>{contact.reach ?? contact.wa_id ? `+${contact.reach ?? contact.wa_id}` : `@${contact.username ?? "number hidden"}`}{numbers.length > 1 && line && `, on ${line.label}`}{contact.lead_source && `. ${contact.lead_source}`}</div>{open.clock && <TheirTime {...open.clock} />}</div>
          {human && conv.waiting_since && <span className="hidden shrink-0 sm:block"><Due at={conv.target_at!} since={conv.waiting_since} escalated={!!conv.escalated_at} promised={conv.promised} /></span>}
          <span className="shrink-0 lg:hidden">{conv.status === "open" && !conv.waiting_since && !conv.needs_human && messages.at(-1)?.direction === "out" ? <CloseNext id={conv.id} lastRead={newer ? undefined : newest?.seq} next={!reasons.length} /> : <NextChat from={conv.id} short />}</span>
          <button className="icon-btn md:hidden" aria-label="Chat actions" aria-expanded={menu} onClick={() => setMenu(!menu)}><EllipsisVertical size={20} /></button>
          <div className={`${menu ? "flex" : "hidden"} order-last w-full flex-wrap items-center gap-3 border-t border-line pt-2 md:order-none md:flex md:w-auto md:border-0 md:pt-0`}>
          <div className="mr-auto flex items-center gap-2 md:mr-0"><Bot size={18} aria-hidden /><span className="font-semibold">AI {conv.ai_on && aiGlobal ? "on" : "off"}</span><Toggle label="AI replies for this chat" on={conv.ai_on && aiGlobal} disabled={busy || !aiGlobal} onChange={(v) => run(() => setAi(conv.id, v))} /></div>
          {conv.waiting_since && conv.status === "open" && canType && <RunButton run={() => needsNoReply(conv.id, newer ? undefined : newest?.seq)}>No reply needed</RunButton>}
          <button className="btn" {...keyFor("pass")} onClick={() => setPass(true)}>Hand over</button>
          <button className="btn" {...keyFor("close")} disabled={busy} onClick={() => run(() => setStatus(conv.id, conv.status === "open" ? "closed" : "open", newer ? undefined : newest?.seq))}>{conv.status === "open" ? "Close" : "Reopen"}</button></div>
          <button ref={infoButton} className="icon-btn" aria-label="Contact details" aria-expanded={info} onClick={onInfo}><Info size={20} /></button>
        </header>
        {conv.needs_human && <p className="border-b border-line bg-ink px-4 py-2 text-white"><strong>{contact.lead_at && conv.handoff_reason?.startsWith("New enquiry from") ? "Call them, or send a template." : "Needs a person."}</strong> {conv.handoff_reason}</p>}
        {kin.length > 0 && <p className="border-b border-line bg-sand px-4 py-2">Also on this deal: {kin.map((k, i) => <span key={k.id}>{i > 0 && ", "}<Link className="link" href={`/inbox?c=${k.id}`}>{k.name}</Link> {k.waiting ? <strong className="text-bad">waiting since <LocalTime at={k.waiting} /></strong> : <>({k.by} replied <LocalTime at={k.said!} />)</>}</span>)}</p>}
        {others.some((o) => o.waiting) && <p className="border-b border-line bg-sand px-4 py-2">Also waiting for an answer on {others.filter((o) => o.waiting).map((o, i) => <span key={o.id}>{i > 0 && ", "}<Link className="link" href={`/inbox?c=${o.id}`}>{o.label}</Link></span>)}.</p>}
        {line?.health === "down" && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-[#fbe9e5] px-4 py-2"><p className="text-bad"><strong>{line.label} can&apos;t send right now.</strong> {line.health_note}</p><button className="btn" disabled={busy} onClick={() => run(() => switchNumber(conv.id), (r) => router.push(`/inbox?c=${r.data}`))}>Continue from another number</button></div>}
        {conv.owner_id && conv.assignee_id && conv.owner_id !== conv.assignee_id && <p className="border-b border-line bg-sand px-4 py-2">{conv.assignee_id === me ? "You are" : `${name(conv.assignee_id) ?? "A colleague"} is`} covering for <strong>{conv.owner_id === me ? "you" : (name(conv.owner_id) ?? "the owner")}</strong>. The customer still sees the same number.</p>}
        {open.repeats.length > 0 && <p className="border-b border-line bg-sand px-4 py-2">In the last 30 days: {open.repeats.map((x) => `${x.reason}, ${x.n} times`).join(". ")}.</p>}
        <div ref={box} className="talk-list flex-1 overflow-y-auto px-4 py-4"><ul className="flex flex-col gap-3">{open.more && <li className="text-center"><Link className="btn" href={at(messages[0].seq)} scroll={false}>Show older messages</Link></li>}{feed.map((x) => (x.m ? <Bubble key={x.m.id} m={x.m} marked={x.m.seq === mark} /> : <EventLine key={`e${x.e!.id}`} e={x.e!} undo={x === feed.at(-1) && x.e!.kind === "no_reply" && !conv.waiting_since && Date.now() - x.at < 3_600_000 ? conv.id : undefined} />))}</ul>{!messages.length && <p className="py-12 text-center text-muted">No messages yet. Start with an approved template.</p>}<div ref={end} /></div>
        {mark && (newer || mark !== messages.at(-1)?.seq) && <div className="flex items-center justify-between gap-3 border-t border-line bg-sand px-4 py-2"><p>{newer ? "You're reading older messages." : "Opened at an earlier message."}</p><Link className="btn" href={at()} scroll={false}>Go to the latest</Link></div>}
        {conv.status === "closed" && reasons.length > 0 && <div className="flex items-center gap-2 overflow-x-auto border-t border-line px-4 py-2" role="group" aria-label="What was it about?"><span className="shrink-0 font-medium">What was it about?</span>{reasons.map((r) => <button key={r} type="button" aria-pressed={open.reason === r} disabled={busy} onClick={() => run(() => setReason(conv.id, r))} className={`btn shrink-0 ${open.reason === r ? "border-ink! bg-sand font-semibold" : ""}`}>{open.reason === r && <Check size={16} aria-hidden />}{r}</button>)}</div>}
        <Composer key={conv.id} deals={deals} away={!!open.clock} lastOut={messages.findLast((m) => m.direction === "out" && (m.sender === "agent" || m.sender === "ai"))?.seq ?? "0"} heard={newer ? undefined : messages.findLast((m) => m.direction === "in")?.seq} latest={mark ? at() : undefined} desk={desk} id={conv.id} later={later} canType={canType} templates={templates} quick={quick} contact={contact} simulator={simulator} tools={tools} lastIn={conv.last_inbound_at} canBook={canBook} canRemind={canRemind} admin={admin} canPromise={conv.promises < 2} waiting={!!conv.waiting_since} team={team} me={me} />
        <Modal open={pass} onClose={() => setPass(false)} title="Hand over this chat"><HandOver conv={conv} team={team} groups={groups} me={me} done={() => setPass(false)} /></Modal>
      </section>
      {info && <aside ref={side} onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented && !(e.target as Element).closest("dialog, input[list]")) { onInfo(); infoButton.current?.focus(); } }} aria-label="Contact details" className="fixed inset-0 z-40 w-full overflow-y-auto border-l border-line bg-card p-4 md:static md:w-80 md:shrink-0">
        <div className="mb-4 flex items-center justify-between"><h2>Details</h2><button className="icon-btn" aria-label="Close details" onClick={() => { onInfo(); infoButton.current?.focus(); }}><X size={18} /></button></div>
        <dl className="mb-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1"><dt className="text-muted">Owner</dt><dd>{name(conv.owner_id) ?? "Not set yet"}</dd><dt className="text-muted">Replying now</dt><dd>{name(conv.assignee_id) ?? (human ? "No one yet" : "AI")}</dd><dt className="text-muted">Group</dt><dd>{groups.find((g) => g.id === conv.team_id)?.name}</dd><dt className="text-muted">Number</dt><dd>{line?.label ?? "Removed"}</dd></dl>
        {others.length > 0 && <div className="mb-5"><h2 className="mb-1">Also writes to</h2><ul>{others.map((o) => <li key={o.id}><Link className="link" href={`/inbox?c=${o.id}`}>{o.label}</Link></li>)}</ul></div>}
        {bookings.length > 0 && <div className="mb-5"><h2 className="mb-1">Bookings</h2><ul>{bookings.map((b) => <li key={b.id} className="flex justify-between gap-2 border-b border-line py-2"><span className="min-w-0"><span className="block truncate font-medium">{b.title}</span>{b.at && <span className="hint"><LocalTime at={b.at} mode="full" /></span>}</span><span className="flex shrink-0 flex-col items-end gap-1"><StatusTag kind={b.kind} status={b.status} />{canBook && ["waiting", "confirmed", "change"].includes(b.status) && <span className="flex gap-3">{b.kind === "visit" && <ModalButton className="link min-h-10" label="Change" title={`Change ${b.title}`}>{(close) => <MoveForm here id={b.id} at={b.at} who={b.user_id} team={team} done={close} />}</ModalButton>}<ModalButton className="link min-h-10" label="Cancel" title={`Cancel ${b.title}`}>{(close) => <CancelForm here id={b.id} kind={b.kind} done={close} />}</ModalButton></span>}</span></li>)}</ul></div>}
        {deals.length > 0 && <div className="mb-5"><h2 className="mb-1">Deals</h2><ul>{deals.map((d) => <li key={d.id} className="flex justify-between gap-2 border-b border-line py-2"><Link href={`/pipeline?d=${d.id}`} className="link min-w-0 truncate">{d.title}{d.whose && d.whose !== d.title && <span className="hint block truncate">with {d.whose}</span>}</Link><span className="text-muted">{d.stage} · {money(d.value, currency)}</span></li>)}</ul></div>}
        <ContactForm key={contact.id} c={contact} />
        <section className="mt-6 border-t border-line pt-5"><h3 className="font-semibold">On here twice?</h3><p className="hint mb-3">{admin ? "Join the two records, so everyone sees one history." : "An admin can join the two records into one."}</p>
          {admin ? <ModalButton label="Join with another record" title="Join two records">{(close) => <Join first={contact} done={(chat) => { close(); router.push(chat ? `/inbox?c=${chat}` : "/inbox"); }} />}</ModalButton> : <RunButton run={() => suggestJoin(conv.id)}>Tell an admin</RunButton>}</section>
        <p className="hint mt-3">Consent: {OPT[contact.opt_in]}{contact.opt_in_source && ` (${contact.opt_in_source})`}</p>{admin && <Link className="link mt-2 inline-block" href={`/settings/access?contact=${contact.id}`}>See who opened this customer</Link>}
      </aside>}
    </>
  );
}

const LATER = [["30", "within 30 minutes"], ["60", "within an hour"], ["180", "within 3 hours"], ["morning", "in the morning"]];
/** "by 6:00 pm", with the day when it isn't today. */
const byTime = (v: string) => { const d = new Date(v), days = Math.round((+new Date(d).setHours(0, 0, 0, 0) - +new Date().setHours(0, 0, 0, 0)) / 86_400_000); return `by ${d.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true })}${days === 0 ? "" : days === 1 ? " tomorrow" : ` on ${d.toLocaleDateString("en-GB", { weekday: "long" })}`}`; };
function Composer({ admin, waiting, deals, away, lastOut, heard, latest, id, canType, templates, quick, contact, simulator, tools, lastIn, canPromise, team, me, canBook, canRemind, later: queued, desk }: { admin: boolean; waiting: boolean; deals: OpenDeal[]; away: boolean; lastOut: string; heard?: string; latest?: string; desk: boolean; later: LaterRow[]; canBook: boolean; canRemind: boolean; team: Props["team"]; me: string; canPromise: boolean; tools: Tool[]; lastIn: Date | null; id: string; canType: boolean; templates: Template[]; quick: Quick[]; contact: Contact; simulator: boolean }) {
  // A note keeps its own text, so a half-written one can never be sent to the customer.
  const [texts, setTexts] = useState({ msg: "", note: "" }), [note, setNote] = useState(false), kind = note ? "note" : "msg", text = texts[kind];
  type Next = string | ((t: string) => string);
  const put = (k: "msg" | "note", t: Next) => setTexts((x) => ({ ...x, [k]: typeof t === "function" ? t(x[k]) : t })), setText = (t: Next) => put(kind, t);
  // What the team had last said when this reply was begun. If someone else has answered since, we ask before sending a second answer.
  const began = useRef<string | null>(null), [ask, setAsk] = useState<{ name: string; body: string; seq: string } | null>(null);
  useEffect(() => { if (!texts.msg) began.current = null; else began.current ??= lastOut; }, [texts.msg, lastOut]);
  const [files, setFiles] = useState<File[]>([]), [step, setStep] = useState("");
  // Kept as it's typed, so opening another chat never loses a reply.
  const draft = `${me}:${id}`;
  // A browser can't keep a file for later, only its name. Without a word about it, "here is our price list" would go out with nothing attached.
  const [gone, setGone] = useState(""), had = useRef(false);
  // Stays the same until something is really sent, so pressing Send again after a lost connection can't send it twice. Kept with the draft, for when the phone closes the app half way.
  const tries = useRef({ n: Math.random().toString(36).slice(2), done: 0 });
  useEffect(() => {
    let here = true;
    const load = () => {
      const d = readDraft(draft, desk), n = readDraft(`${draft}:note`, desk), key = /^(\w+):(\d+)$/.exec(readDraft(`${draft}:key`, desk));
      if (key) tries.current = { n: key[1], done: Number(key[2]) };
      if (d) put("msg", d);
      if (d || key) setGone(readDraft(`${draft}:files`, desk)); // The words can have left with the first of three photos.
      if (n) { put("note", n); if (!d) setNote(true); }
    };
    const going = leaving.get(draft);
    if (going) { setBusy(true); setStep("Still sending your last message"); void going.then((ok) => { if (!here) return; setBusy(false); setStep(""); if (!ok) load(); }); } else load();
    return () => { here = false; };
  }, [draft, desk]);
  useEffect(() => { if (files.length) { had.current = true; setGone(""); } else if (!had.current) return; saveDraft(`${draft}:files`, desk, files.map((f) => f.name).join(", ")); }, [files, draft, desk]);
  const kept = note ? `${draft}:note` : draft;
  const write = (t: string) => { setText(t); saveDraft(kept, desk, t); };
  const now = useRef(texts); now.current = texts;
  const [tpl, setTpl] = useState(false);
  const [final, setFinal] = useState(""), [promise, setPromise] = useState(""), [later, setLater] = useState(false);
  const [more, setMore] = useState(false);
  const [at, setAt] = useState(""), [timing, setTiming] = useState(false);
  const [busy, setBusy] = useState(false), [recording, setRecording] = useState(false), [mic, setMic] = useState(false);
  useEffect(() => setMic(canRecord()), []);
  const toast = useToast();
  const router = useRouter();
  const box = useRef<HTMLTextAreaElement>(null);
  const hits = !note && text.startsWith("/") ? quick.filter((q) => q.shortcut.startsWith(text.slice(1).toLowerCase())) : [];
  async function fill(q: Quick) {
    if (q.file) {
      const r = await fetch(`/api/saved/${q.id}`).catch(() => null);
      if (!r?.ok) return toast(`${q.file} couldn't be loaded. Try again.`, true);
      await attach([new File([await r.blob()], q.file, { type: r.headers.get("content-type") ?? "" })]);
    }
    write(q.body); box.current?.focus();
  }
  async function attach(list: FileList | File[] | null) {
    const chosen = [...(list ?? [])], room = MAX_FILES - files.length;
    if (chosen.length > room) toast(`You can send up to ${MAX_FILES} at a time. Only the first ${room} were added.`, true);
    const ready = await Promise.all(chosen.slice(0, room).map((f) => fit(f).catch(() => f)));
    setFiles((x) => [...x, ...ready]); setMore(false); box.current?.focus();
  }
  async function submit(anyway?: string) {
    if (busy || (!text.trim() && !files.length)) return;
    // A shortcut is filled in, never sent as typed.
    const word = !note && /^\/\S+$/.exec(text.trim()) ? text.trim().slice(1).toLowerCase() : null;
    if (word) {
      const pick = quick.find((q) => q.shortcut === word) ?? quick.find((q) => q.shortcut.startsWith(word));
      if (pick) return void fill(pick); toast(`There's no quick reply called ${word}. Remove the / to send it as a message.`, true);
      return box.current?.focus();
    }
    if (timing && !note && !at) return toast("Choose when to send it, or press Send now instead.", true);
    if (promise && files.length > 1 && !note) return toast("Send the photos first, then say when you'll reply.", true);
    if (!note && files.length && text.length > 1024) return toast(`Text with a photo or file can be up to 1,024 characters, and this is ${text.length.toLocaleString("en")}. Send the text first, then the ${files.length > 1 ? "files" : "file"}.`, true);
    setBusy(true); setAsk(null);
    let left: (ok: boolean) => void = () => {};
    const going = new Promise<boolean>((r) => { left = r; }), end = (ok: boolean) => { if (leaving.get(draft) === going) leaving.delete(draft); left(ok); };
    leaving.set(draft, going);
    // The box empties at once, so the next message can be typed while this one leaves. If it fails, the words come back.
    const back = () => { const t = now.current[kind], all = t ? `${text}\n${t}` : text; put(kind, all); saveDraft(kept, desk, all); }; put(kind, "");
    // A time or promise belongs to this message. One chosen for the next message while this leaves is kept.
    if (!note) { setPromise(""); setAt(""); setTiming(false); }
    const again = () => { if (!note) { setPromise((x) => x || promise); setAt((x) => x || at); setTiming((x) => x || timing); } };
    const all = note ? [] : files, count = Math.max(all.length, 1);
    let ok = "";
    // One at a time, so they arrive in order. If one fails, it and the rest stay here to try again.
    for (let i = 0; i < count; i++) {
      if (count > 1) setStep(`Sending ${i + 1} of ${count}`);
      saveDraft(`${draft}:key`, desk, `${tries.current.n}:${tries.current.done}`);
      const f = new FormData();
      f.set("key", `${tries.current.n}:${tries.current.done}`); f.set("conversation", id); f.set("body", i ? "" : text); if (note) f.set("note", "1"); else { if (all[i]) f.set("file", all[i]); if (timing && at) f.set("at", new Date(at).toISOString()); else if (promise) f.set("promise", promise); else if (final === text) f.set("final", "1"); if (!i) f.set("seen", anyway ?? began.current ?? lastOut); if (heard) f.set("heard", heard); }
      const r = await sendReply(null, f).catch(() => ({ error: "Could not reach the server. What wasn't sent is still here.", data: undefined }));
      if (r?.data?.newer) { end(false); back(); again(); setAsk(r.data.newer); setBusy(false); setStep(""); router.refresh(); return; }
      if (r?.error) { end(false); if (!i) back(); again(); toast(count > 1 ? `${all[i].name}: ${r.error}` : r.error, true); setFiles((x) => x.filter((y) => !all.slice(0, i).includes(y))); setBusy(false); setStep(""); if (i) router.refresh(); return; }
      tries.current.done++;
      if (!note) saveDraft(`${draft}:files`, desk, all.slice(i + 1).map((x) => x.name).join(", "));
      if (r && "ok" in r && r.ok) ok = r.ok;
      if (!i) saveDraft(kept, desk, now.current[kind]);
    }
    saveDraft(`${draft}:key`, desk, ""); if (!note) saveDraft(`${draft}:files`, desk, ""); end(true);
    if (note) { setNote(false); setBusy(false); router.refresh(); box.current?.focus(); return; }
    setBusy(false); setStep(""); had.current = true; setGone(""); setFiles((x) => x.filter((y) => !all.includes(y))); if (ok) toast(ok); if (latest) router.push(latest, { scroll: false }); else router.refresh();
    box.current?.focus();
  }
  const locked = !canType && !note;
  const [help, setHelp] = useState<{ summary: string; draft: string } | null>(null);
  const [thinking, setThinking] = useState(false);
  async function assist() {
    setThinking(true);
    const r = await catchUp(id).catch(() => ({ error: "Could not reach the server." } as { error: string; data?: undefined }));
    setThinking(false);
    if (r?.error) return toast(r.error, true);
    setHelp(r!.data); if (r!.data.draft && !text.trim()) setText(r!.data.draft);
    box.current?.focus();
  }
  const left = lastIn ? WINDOW_MS - (Date.now() - new Date(lastIn).getTime()) : 0;
  return (
    <div className="border-t border-line bg-card p-3">
      {queued.length > 0 && <ul className="mb-2 divide-y divide-line rounded-lg border border-line">{queued.map((l) => <li key={l.id} className="flex items-center justify-between gap-2 px-3 py-1.5"><span className="min-w-0"><span className={`block font-medium ${l.status === "held" ? "text-bad" : ""}`}>{l.status === "held" ? `Not sent. ${l.problem}` : <>Goes out <LocalTime at={l.send_at} mode="full" /></>}</span><span className="hint block truncate">{l.template ? fillVars(l.template, l.variables) : l.body}</span></span><span className="flex shrink-0 gap-1">{!l.template && canType && !note && <button type="button" className="btn" onClick={async () => { const r = await dropLater(l.id); if (r?.error) return toast(r.error, true); write(l.body); router.refresh(); box.current?.focus(); }}>Edit</button>}<RunButton label={l.status === "held" ? "Dismiss" : "Cancel scheduled message"} run={() => dropLater(l.id)}>{l.status === "held" ? "Dismiss" : "Cancel"}</RunButton></span></li>)}</ul>}
      {note && <p className="mb-2 flex items-center justify-between font-medium md:hidden">Private note<button type="button" className="link" onClick={() => setNote(false)}>Write to the customer instead</button></p>}
      {timing && !note && <div className="mb-2 rounded-lg bg-sand px-3 py-2.5"><label className="field max-w-64"><span>Send it at</span><input className="input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></label><p className="hint mt-2">Between 9:00 and 20:00{away && " for them"}{lastIn && <>, and before <LocalTime at={new Date(+new Date(lastIn) + WINDOW_MS - 5 * 60_000)} mode="full" /></>}. If they write first, it&apos;s kept back and you&apos;re told.</p><button type="button" className="link mt-1 md:hidden" onClick={() => { setTiming(false); setAt(""); }}>Send now instead</button></div>}
      <p role="status" className="sr-only">{hits.length > 0 ? `${hits.length} quick ${hits.length === 1 ? "reply matches" : "replies match"}. Enter fills in ${hits[0].shortcut}.` : help && !note ? help.summary : ""}</p>
      {hits.length > 0 && <ul className="mb-2 max-h-44 overflow-y-auto rounded-lg border border-line bg-white">{hits.map((h) => <li key={h.id}><button type="button" className="w-full px-3 py-2 text-left hover:bg-sand" onClick={() => void fill(h)}><strong>/{h.shortcut}</strong>{h.file && <Paperclip size={14} className="ml-1.5 inline" aria-label={`With ${h.file}`} />} <span className="text-muted">{h.body}</span></button></li>)}</ul>}
      {help && !note && <div className="mb-2 flex items-start justify-between gap-2 rounded-lg bg-sand px-3 py-2"><p>{help.summary}{help.draft && <span className="hint block">Check the draft before you send it.</span>}</p><button type="button" className="icon-btn -m-2" aria-label="Close summary" onClick={() => setHelp(null)}><X size={16} /></button></div>}
      {canType && left < 3 * 3600_000 && <p className={`mb-2 ${waiting ? "font-medium text-bad" : "text-muted"}`} suppressHydrationWarning>Reply before <LocalTime at={new Date(new Date(lastIn!).getTime() + WINDOW_MS)} />. After that WhatsApp only allows templates.</p>}
      {ask && !note && <div role="alert" className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-sand px-3 py-2"><p className="min-w-0 flex-1"><strong>{ask.name} replied while you were writing.</strong><span className="block truncate text-muted">{ask.body}</span></p><button type="button" className="btn" disabled={busy} onClick={() => void submit(ask.seq)}>Send mine too</button></div>}
      {locked && <p className="mb-2 text-muted">{lastIn ? `The 24-hour reply window is closed. WhatsApp only allows an approved template until ${contactName(contact)} writes again.` : `${contactName(contact)} hasn't written to you on WhatsApp yet, so only an approved template can be sent.`}</p>}
      {later && !note && <div className="mb-2 rounded-lg bg-sand px-3 py-2.5"><p className="mb-2 font-medium">When will you have an answer?</p><div className="flex flex-wrap gap-1.5">{LATER.map(([v, l]) => <button key={v} type="button" className="btn" onClick={() => { setPromise(v); setLater(false); if (!text.trim()) setText(`Let me check this and get back to you ${l}.`); box.current?.focus(); }}>{l[0].toUpperCase() + l.slice(1)}</button>)}</div><form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get("by")); if (+new Date(v) < Date.now()) return toast("Choose a time that hasn't passed.", true); setPromise(`at:${new Date(v).toISOString()}`); setLater(false); if (!text.trim()) setText(`Let me check this and get back to you ${byTime(v)}.`); box.current?.focus(); }}><label className="field"><span>Or by an exact time</span><input className="input" type="datetime-local" name="by" required /></label><button className="btn">Use this time</button></form><p className="hint mt-2">The clock runs to that time. If you miss it, a colleague is asked to help.</p></div>}
      {promise && !note && <p className="tag mb-2"><Clock size={14} aria-hidden />You&apos;ll reply {promise.startsWith("at:") ? byTime(promise.slice(3)) : LATER.find(([v]) => v === promise)![1]}<button type="button" aria-label="Remove promise" onClick={() => setPromise("")}><X size={14} /></button></p>}
      {!promise && !note && canPromise && final !== text && isHolding(text) && <p className="mb-2 text-muted">This won&apos;t stop the clock, because it isn&apos;t an answer yet. <button type="button" className="link" onClick={() => setLater(true)}>Say when you&apos;ll reply</button>{!files.length && <> or <button type="button" className="link" onClick={() => { setFinal(text); box.current?.focus(); }}>this is my answer</button></>}</p>}
      {!note && files.filter((f) => f.type.startsWith("audio/")).map((f) => <div key={`${f.name}${f.lastModified}`} className="mb-2"><Listen file={f} /></div>)}
      {gone && !note && <p role="status" className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-[#fff5d6] px-3 py-1.5"><span className="min-w-0"><strong className="break-words">{gone}</strong> is no longer attached. Attach it again before you send.</span><button type="button" className="icon-btn shrink-0" aria-label="Send without it" onClick={() => { setGone(""); saveDraft(`${draft}:files`, desk, ""); }}><X size={16} /></button></p>}
      {files.length > 0 && !note && <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="Files to send">{files.map((f, i) => <li key={i} className="tag max-w-56"><Paperclip size={14} className="shrink-0" aria-hidden /><span className="truncate">{f.name}</span><button type="button" className="-my-1 -mr-1 p-1.5" aria-label={`Remove ${f.name}`} disabled={busy} onClick={() => setFiles(files.filter((_, k) => k !== i))}><X size={14} /></button></li>)}{step && <li className="hint self-center" role="status">{step}</li>}</ul>}
      <div className="flex items-end gap-1.5">
        {!locked && <button type="button" className="icon-btn mb-0.5 md:hidden" aria-label={more ? "Fewer options" : "More options"} aria-expanded={more} onClick={() => setMore(!more)}><Plus size={22} className={`transition-transform duration-200 ${more ? "rotate-45" : ""}`} aria-hidden /></button>}
        {recording && !note && <Recorder onNote={(f) => void attach([f])} onEnd={() => { setRecording(false); requestAnimationFrame(() => box.current?.focus()); }} />}
        {!locked && !(recording && !note) && <textarea ref={box} rows={2} className={`input resize-none ${note ? "bg-[#fff5d6]!" : ""}`} aria-label={note ? "Private note" : "Message"} placeholder={note ? "Write a note only your team can see" : "Write a message, or / for quick replies"} value={text} maxLength={4096} onChange={(e) => write(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !matchMedia("(pointer: coarse)").matches) { e.preventDefault(); void submit(); } }} />}
        {!locked && !(recording && !note) && <button type="button" className="btn btn-brand" disabled={busy || (!text.trim() && !files.length)} onClick={() => submit()}><Send size={17} aria-hidden /><span className="sr-only md:not-sr-only">{note ? "Add\u00a0note" : timing ? "Schedule" : "Send"}</span></button>}
      </div>
      <div className={`${more || locked ? "grid grid-cols-2" : "hidden"} mt-2 gap-1.5 md:flex md:flex-wrap md:gap-0.5 ${locked ? "" : "tools"}`}>
        <button type="button" className={`btn ${note ? "bg-[#fff5d6]!" : ""}`} aria-pressed={note} disabled={recording} {...keyFor("note")} onClick={() => { setNote(!note); setMore(false); requestAnimationFrame(() => box.current?.focus()); }}><StickyNote size={16} aria-hidden />Note{!note && texts.note.trim() && <span className="size-2 rounded-full bg-brand" title="You have a note you didn't finish"><span className="sr-only">, not finished</span></span>}</button>
        {canType && !note && <label className="btn focus-within:outline-2"><Paperclip size={16} aria-hidden />Attach<input type="file" multiple className="sr-only" onChange={(e) => { void attach(e.target.files).then(() => { e.target.value = ""; }); }} /></label>}
        {canType && !note && mic && <button type="button" className="btn" disabled={recording || files.length >= MAX_FILES} onClick={() => { setRecording(true); setMore(false); }}><Mic size={16} aria-hidden />Voice note</button>}
        {canType && !note && <button type="button" className="btn" disabled={thinking} onClick={assist}><Sparkles size={16} aria-hidden />{thinking ? "Reading…" : "Catch me up"}</button>}
        {canType && !note && canPromise && <button type="button" className="btn" aria-expanded={later} onClick={() => { setLater(!later); setMore(false); }}><Clock size={16} aria-hidden />More time</button>}
        {canType && !note && <button type="button" className="btn" aria-expanded={timing} onClick={() => { setTiming(!timing); setAt(""); setMore(false); }}><CalendarClock size={16} aria-hidden />{timing ? "Send now instead" : "Send later"}</button>}
        {tools.length > 0 && <LookUp tools={tools} id={id} phone={contact.reach ?? contact.wa_id} onUse={canType ? (t) => { setNote(false); put("msg", (x) => { const all = x ? `${x}\n${t}` : t; saveDraft(draft, desk, all); return all; }); } : undefined} />}
        {canBook && <ModalButton label={<><CalendarCheck size={16} aria-hidden />Book</>} title="Book">{(close) => <BookForm conversation={id} team={team} me={me} canTell={canType} done={close} />}</ModalButton>}
        {canRemind && <ModalButton label={<><BellPlus size={16} aria-hidden />Follow up</>} title="Follow up with this customer">{(close) => <Remind id={id} deals={deals} done={close} />}</ModalButton>}
        {(contact.reach ?? contact.wa_id) && <ModalButton label={<><Phone size={16} aria-hidden />Call</>} title={`Call ${contactName(contact)}`}>{(close) => <div className="flex flex-col gap-4">
          {(contact.reach ?? contact.wa_id)!.includes("•") ? <p className="text-muted">Their number is hidden from you. Ask an admin or a group lead to call.</p> : <a className="btn btn-brand self-start" href={`tel:+${(contact.reach ?? contact.wa_id)}`}><Phone size={16} aria-hidden />+{(contact.reach ?? contact.wa_id)}</a>}
          <div><p className="mb-2 font-semibold">How did it go?</p><div className="flex flex-wrap gap-2">{([["talked", "We spoke"], ["none", "No answer"], ["wrong", "Wrong number"]] as const).filter(([k]) => k !== "wrong" || !lastIn).map(([k, l]) => <button key={k} type="button" className="btn" onClick={async () => { const x = await recordCall(id, k); if (x?.error) return toast(x.error, true); if (x?.ok) toast(x.ok); close(); router.refresh(); }}>{l}</button>)}</div><p className="hint mt-2">This is kept in the chat&apos;s history. If they don&apos;t answer, you get 2 more hours.{!lastIn && " A wrong number closes the chat."}</p></div></div>}</ModalButton>}
        <button type="button" className={`btn ${locked ? "btn-brand" : ""}`} onClick={() => setTpl(true)}><FileText size={16} aria-hidden />{locked ? "Send template" : "Template"}</button>
      </div>
      <Modal open={tpl} onClose={() => setTpl(false)} title="Send a template">{templates.length ? <TemplateForm id={id} templates={templates} contact={contact} lastOut={lastOut} heard={heard} done={() => setTpl(false)} /> : <p className="text-muted">No approved templates yet. {admin ? <>Add one in <Link className="link" href="/settings/templates">Settings</Link>{!simulator && ", or sync from Meta"}.</> : "Ask an admin to add one."}</p>}</Modal>
    </div>
  );
}
/** One tap for the usual days. It becomes a follow-up on the customer's deal, so nothing lives in someone's head. */
function Remind({ id, deals, done }: { id: string; deals: OpenDeal[]; done: () => void }) {
  const [note, setNote] = useState(""), [on, setOn] = useState(""), [run, busy] = useRun();
  const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); }, [has, setHas] = useState<{ on: string; note: string; title: string; who: string | null; day: string } | null>(null), choices = deals.filter((d) => d.kind !== "lost"), [deal, setDeal] = useState(choices[0]?.id ?? ""), go = (day: string, replace = false) => run(() => remindMe(id, day, note, replace, deal || undefined), (r) => (r.data?.has ? setHas({ ...r.data.has, day }) : done()));
  if (has) return <div className="flex flex-col gap-5"><p><strong>{has.title}</strong> {has.who ? `already has a follow-up from ${has.who} on` : "already has a follow-up on"} <strong>{new Date(`${has.on}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}</strong>{has.note && <>: “{has.note}”</>}. Replace it?</p><div className="flex justify-end gap-2"><button type="button" className="btn" onClick={() => setHas(null)}>Keep it</button><button type="button" className="btn btn-brand" disabled={busy} onClick={() => go(has.day, true)}>Replace</button></div></div>;
  return <div className="flex flex-col gap-4">{choices.length > 1 ? <label className="field"><span>For</span><select className="input" value={deal} onChange={(e) => setDeal(e.target.value)}>{choices.map((d) => <option key={d.id} value={d.id}>{d.title}, {d.stage}{d.due ? `, follow-up on ${new Date(`${d.due}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}</option>)}</select></label> : choices[0] && <p className="text-muted">For <strong className="text-ink">{choices[0].title}</strong>{choices[0].due && `, which has a follow-up on ${new Date(`${choices[0].due}T00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`}.</p>}
    <label className="field"><span>What to do (optional)</span><input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Ask if they liked the trial class" /></label>
    <div className="flex flex-wrap gap-2">{([[1, "Tomorrow"], [3, "In 3 days"], [7, "Next week"]] as const).map(([n, l]) => <button key={n} type="button" className="btn" disabled={busy} onClick={() => go(inDays(n))}>{l}</button>)}</div>
    <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); go(on); }}><label className="field"><span>Or on</span><input className="input" type="date" required min={inDays(0)} value={on} onChange={(e) => setOn(e.target.value)} /></label><button className="btn" disabled={busy}>Set</button></form></div>;
}
function TemplateForm({ id, templates, contact, lastOut, heard, done }: { lastOut: string; heard?: string; id: string; templates: Template[]; contact: Contact; done: () => void }) {
  const [t, setT] = useState(templates[0]);
  const [vars, setVars] = useState<string[]>([contact.name.split(" ")[0]]), [at, setAt] = useState(""), [began] = useState(lastOut), [newer, setNewer] = useState<{ name: string; body: string; seq: string } | null>(null);
  return (
    <Form action={sendTemplate} submit={at ? "Schedule template" : newer ? "Send mine too" : "Send template"} onDone={(r) => (r.data?.newer ? setNewer(r.data.newer) : done())}>
      {newer && <p role="alert" className="rounded-lg bg-sand px-3 py-2"><strong>{newer.name} just wrote to them.</strong><span className="block text-muted">{newer.body}</span></p>}
      <input type="hidden" name="seen" value={newer?.seq ?? began} /><input type="hidden" name="heard" value={heard ?? ""} />
      <input type="hidden" name="at" value={at && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : ""} />
      <input type="hidden" name="conversation" value={id} />
      <label className="field"><span>Template</span><select className="input" name="template" value={t.id} onChange={(e) => setT(templates.find((x) => x.id === e.target.value)!)}>{templates.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.language}, {x.category.toLowerCase()})</option>)}</select></label>
      {Array.from({ length: t.variable_count }, (_, i) => <label key={i} className="field"><span>Fill in “{around(t.body, i + 1)}”</span><input className="input" name="var" required value={vars[i] ?? ""} onChange={(e) => setVars(Object.assign([...vars], { [i]: e.target.value }))} /></label>)}
      <TemplateFile key={t.id} t={t} />
      <div className="rounded-xl bg-brand px-3.5 py-2 whitespace-pre-wrap text-onbrand">{fillVars(t.body, Array.from({ length: t.variable_count }, (_, i) => vars[i] || `{{${i + 1}}}`))}</div>
      <label className="field"><span>Send at</span><input className="input" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /><small>Leave empty to send now. Otherwise between 9:00 and 20:00. </small></label>
      {at && <label className="flex items-start gap-3"><input type="checkbox" name="even_so" value="1" className="mt-1.5" /><span><span className="block font-medium">Send it even if they write before then</span><span className="hint">Good for reminders. Without this, it&apos;s kept back once they write. It&apos;s always kept back while they&apos;re waiting for an answer, if a colleague takes over, or if they opt out.</span></span></label>}
    </Form>
  );
}
