import { contactName } from "@/components/bits";
import { appRoute } from "@/lib/app-api";
import { can } from "@/lib/auth";
import { loadDesk } from "@/lib/today";

/** The first page of the phone app: the same things as this person's dashboard on the website. */
export const GET = appRoute(async (ctx) => {
  const d = await loadDesk(ctx);
  if (!d) return { member: false };
  const { ws } = ctx, n = (v: object) => contactName(v as Parameters<typeof contactName>[0]), num = (v: unknown) => (v == null ? null : Number(v)), hides = (m: string) => ws.hidden.includes(m), open = d.rules.open_ranks || can(ctx.role, "admin");
  return {
    member: true, available: d.me.available, leave: d.me.leave,
    waiting: d.waiting.map((v) => ({ id: v.id, name: n(v), preview: v.preview, waiting_since: v.waiting_since, target_at: v.target_at, promised: v.promised, escalated_at: v.escalated_at, owner: v.owner_id && v.owner_id !== ctx.user.id ? v.owner : null })),
    covered: d.covered.map((v) => ({ id: v.id, name: n(v), by: v.handler, waiting: v.waiting })),
    follow: hides("pipeline") ? [] : d.follow.map((f) => ({ id: f.id, title: f.title, note: f.follow_up_note, call: f.call, late: f.late || f.owed_late, owed: num(f.owed), whose: f.whose, contact: f.contact_id })),
    visits: d.visits.map((b) => ({ id: b.id, title: b.title, name: n(b), at: b.at, status: b.status, leaving: b.leaving, chat: b.conversation_id })),
    held: d.held.map((l) => ({ id: l.id, chat: l.conversation_id, name: n(l), problem: l.problem })),
    notes: d.notes.map((x) => ({ id: x.id, body: x.body, author: x.author, chat: x.conversation_id })),
    week: { answered: d.stats.answered, helped: d.stats.helped, met: d.stats.met, own: d.stats.own, missed: d.stats.missed, median: num(d.stats.median) },
    target: d.aim ? { won: d.aim.won, target: d.aim.target } : null,
    month: d.mine && !hides("leaderboard") ? { points: d.mine.points, wins: d.mine.wins, helped: d.mine.helped + d.mine.covers + d.mine.rescues, awards: d.mine.awards, rank: open ? d.mine.rank : null, behind: open && d.ahead ? { name: d.ahead.name, points: d.ahead.points - d.mine.points } : null } : null,
  };
});
