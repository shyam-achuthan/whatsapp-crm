import Link from "@/components/link";
import { notFound } from "next/navigation";
import { dropCoaching } from "@/app/actions/review";
import { contactName, Page } from "@/components/bits";
import { LocalTime, RunButton } from "@/components/ui";
import { Availability, LeavePlanner, type Leave } from "@/components/desk";
import { cloak, mayPlan } from "@/lib/access";
import { can, requireCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mayReview, reviewWeek, type Point } from "@/lib/review";
import { pct, secs } from "../../dashboard/mine";
import { NoteForm } from "./view";
export const metadata = { title: "One person" };

const KIND = { lost: "Deal lost", closed: "Closed while the customer was waiting", late: "Answered late", missed: "Moved to a colleague", won: "Deal won" };
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export default async function Review({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ w?: string }> }) {
  const ctx = await requireCtx(), { ws, role, leads, user } = ctx, { id } = await params, { w } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id) || !(await mayReview(ctx, id))) notFound();
  const self = id === user.id, admin = can(role, "admin");
  // On a Monday the new week has nothing in it yet, so the finished one opens first.
  const monday = new Date().toLocaleDateString("en-US", { weekday: "short", timeZone: ws.timezone }) === "Mon";
  const ago = /^[0-8]$/.test(w ?? "") ? Number(w) : monday ? 1 : 0;
  const plans = !self && (await mayPlan(ctx, id));
  const [[person], r, notes, [state], leave, people] = await Promise.all([
    sql`select name from users where id = ${id}`,
    reviewWeek(sql, ws.id, ws.timezone, id, ago, admin || self ? null : leads),
    sql`select n.id, n.body, n.at, n.seen_at, n.author_id, u.name as author, n.conversation_id from coaching_notes n left join users u on u.id = n.author_id where n.workspace_id = ${ws.id} and n.user_id = ${id} order by n.at desc limit 20`,
    sql`select m.available, (select max(a.ends_at) from absences a where a.workspace_id = m.workspace_id and a.user_id = m.user_id and now() between a.starts_at and a.ends_at) as leave from memberships m where m.workspace_id = ${ws.id} and m.user_id = ${id}`,
    sql<Leave[]>`select a.id, u.name, c.name as cover, a.starts_at, a.ends_at from absences a join users u on u.id = a.user_id left join users c on c.id = a.cover_id where a.workspace_id = ${ws.id} and a.user_id = ${id} and a.ends_at > now() order by a.starts_at`,
    sql<{ id: string; name: string }[]>`select u.id, u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} order by u.name`,
  ]);
  const { now, before } = r, first = person.name.split(" ")[0], prev = ago ? "week before" : "last week";
  const figures = [["Answered", String(now.answered), String(before.answered)], ["In time", pct(now.met, now.own), pct(before.met, before.own)], ["Median reply", secs(now.median), secs(before.median)], ["Missed", String(now.missed), String(before.missed)],
    ["Closed early", String(now.closed), String(before.closed)], ["Deals won", String(now.won), String(before.won)], ["Deals lost", String(now.lost), String(before.lost)]];
  const list = (rows: Point[]) => <ul className="divide-y divide-line">{cloak(ctx, rows).map((p) => <li key={p.id + p.kind}><Link href={`/inbox?c=${p.id}${p.seq ? `&m=${p.seq}` : ""}`} className="flex min-h-14 items-center justify-between gap-4 rounded-lg py-2 transition-colors hover:bg-sand/60"><span className="min-w-0"><strong className="block truncate">{contactName(p as any)}</strong><span className="text-muted">{KIND[p.kind]}{p.kind === "late" && `, after ${secs(p.detail)}`}{p.kind === "lost" && p.detail && `: ${p.detail.toLowerCase()}`}</span></span><span className="hint shrink-0"><LocalTime at={p.at} /></span></Link></li>)}</ul>;
  return (
    <Page title={self ? "Your week" : person.name} intro={`${day(r.range.from)} to ${day(r.range.to)}${ago ? "" : ", so far"}. Only ${self ? "you, your lead and admins" : `${first}, their lead and admins`} can see this page.`} actions={<>
      {ago < 8 && <Link className="btn" href={`/performance/${id}?w=${ago + 1}`}>Week before</Link>}{ago > 0 && <Link className="btn" href={`/performance/${id}?w=${ago - 1}`}>{ago === 1 ? "This week" : "Week after"}</Link>}</>}>
      <dl className="mb-10 grid grid-cols-2 gap-x-8 border-y border-line sm:grid-cols-4 xl:grid-cols-7">{figures.map(([k, v, b]) => <div key={k} className="py-4"><dt className="text-muted">{k}</dt><dd className={`tracking-tight tabular-nums ${v === "No data" ? "text-lg text-muted" : "text-2xl font-semibold"}`}>{v}</dd><dd className="hint tabular-nums">{b === "No data" ? `Nothing ${prev}` : `${b} ${prev}`}</dd></div>)}</dl>
      <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-[3fr_2fr]">
        <div className="flex flex-col gap-10">
          <section><h2>Worth talking about</h2><p className="hint mb-2">Up to 10 chats. Read what was said before deciding what it means.</p>{r.talk.length ? list(r.talk) : <p className="border-t border-line py-4 text-muted">Nothing stood out this week.</p>}</section>
          {r.well.length > 0 && <section><h2>Went well</h2><p className="hint mb-2">Open a good reply and choose &quot;Save as quick reply&quot; to share it with the team.</p>{list(r.well)}</section>}
        </div>
        <div className="flex flex-col gap-10">{plans && state && <section><h2 className="mb-3">Today and leave</h2><div className="mb-4 border-y border-line py-3"><Availability on={state.available} id={id} name={first} leave={state.leave} /></div><p className="hint mb-4">Waiting chats move to colleagues when {first} is away. {first} is told about any change you make here.</p><LeavePlanner leave={leave} people={people} who={id} /></section>}
        <section><h2 className="mb-3">{self ? "Notes for you" : `Notes for ${first}`}</h2>
          {!self && <NoteForm user={id} name={first} chats={cloak(ctx, [...r.talk, ...r.well]).map((p) => ({ id: p.id, label: `${contactName(p as any)}, ${KIND[p.kind].toLowerCase()}` })).filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i)} />}
          {notes.length ? <ul className={`divide-y divide-line ${self ? "border-t border-line" : "mt-6"}`}>{notes.map((n) => <li key={n.id} className="py-4"><p className="whitespace-pre-wrap">{n.body}</p><p className="hint mt-1 flex flex-wrap items-center gap-x-3">{n.author ?? "Someone who left"}, <LocalTime at={n.at} mode="full" />{!self && <span>{n.seen_at ? "Read" : "Not read yet"}</span>}{n.conversation_id && <Link className="link" href={`/inbox?c=${n.conversation_id}`}>Open the chat</Link>}</p>{n.author_id === user.id && <div className="mt-2"><RunButton run={dropCoaching.bind(null, n.id)} confirm="Delete this note?">Delete</RunButton></div>}</li>)}</ul> : self && <p className="border-t border-line py-4 text-muted">No notes yet.</p>}
        </section></div>
      </div>
    </Page>
  );
}
