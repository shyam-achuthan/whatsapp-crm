import { Avatar, Empty, Page } from "@/components/bits";
import { can, requireModule } from "@/lib/auth";
import { sql } from "@/lib/db";
import { REPLY_CAP, rulesOf, standings, thisMonth } from "@/lib/game";
import { secs } from "../dashboard/mine";
import { RulesButton } from "./rules";
export const metadata = { title: "Leaderboard" };
export const monthName = (m: string, year = false) => new Date(`${m}T12:00Z`).toLocaleDateString("en", { month: "long", ...(year && { year: "numeric" }), timeZone: "UTC" });
export default async function Leaderboard() {
  const { ws, user, role } = await requireModule("leaderboard"), admin = can(role, "admin");
  const rules = await rulesOf(sql, ws.id), month = thisMonth(ws.timezone);
  const list = await standings(sql, ws.id, ws.timezone, month, rules);
  const past = await sql<{ month: string; name: string; points: number; awards: string[] }[]>`select month::text as month, name, points, awards from month_results where workspace_id = ${ws.id} and (rank = 1 or cardinality(awards) > 0) order by month desc, rank, name limit 40`;
  const shown = admin || rules.open_ranks ? list : list.filter((s) => s.id === user.id);
  const wins = list.reduce((a, s) => a + s.wins, 0), top = Math.max(1, ...list.map((s) => s.points));
  const days = Math.max(0, Math.round((Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 1) - Date.parse(`${new Intl.DateTimeFormat("en-CA", { timeZone: ws.timezone }).format(new Date())}T00:00Z`)) / 86_400_000));
  const months = [...new Set(past.map((p) => p.month))];
  if (!rules.enabled) return <Page title="Leaderboard" actions={admin && <RulesButton rules={rules} />}><Empty title="The monthly game is off">{admin ? "Turn it on under Rules to give points for wins and for covering colleagues." : "An admin can turn it on."}</Empty></Page>;
  return (
    <Page title={monthName(month)} intro={`${days} ${days === 1 ? "day" : "days"} left. Everyone starts again from zero next month.${rules.prize ? ` This month's prize: ${rules.prize}.` : ""}`} actions={admin && <RulesButton rules={rules} />}>
      {rules.team_goal && <section className="mb-10"><div className="mb-2 flex items-baseline justify-between gap-4"><h2>Team goal</h2><p className="tabular-nums"><strong className="text-xl">{wins}</strong> <span className="text-muted">of {rules.team_goal} deals won</span></p></div><div className="bar" role="progressbar" aria-label="Team goal" aria-valuenow={wins} aria-valuemin={0} aria-valuemax={rules.team_goal}><span style={{ "--to": Math.min(1, wins / rules.team_goal) } as any} /></div>{wins >= rules.team_goal && <p className="mt-2 font-semibold text-good">Goal reached. Well done, everyone.</p>}</section>}
      <ol className="stagger mb-12">
        {shown.map((s) => <li key={s.id} className={`grid grid-cols-[2rem_auto_1fr_auto] items-center gap-x-4 gap-y-1 border-t border-line py-4 last:border-b ${s.id === user.id ? "-mx-4 rounded-xl border-transparent! bg-card px-4" : ""}`}>
          <span className={`text-center text-xl font-bold tabular-nums ${s.points && s.rank === 1 ? "text-brand" : "text-muted"}`}>{s.points ? s.rank : "·"}</span><Avatar name={s.name} size={40} />
          <div className="min-w-0"><p className="truncate font-semibold">{s.name}{s.id === user.id && <span className="font-normal text-muted"> (you)</span>}</p><p className="hint">{[s.wins && `${s.wins} won`, s.helped && `${s.helped} helped`, s.rescues && `${s.rescues} rescued`, s.covers && `${s.covers} covered`, s.replies && `${s.replies} on time`].filter(Boolean).join(", ") || "No points yet"}</p>{s.awards.length > 0 && <p className="mt-1 flex flex-wrap gap-1">{s.awards.map((a) => <span key={a} className="tag">{a}</span>)}</p>}</div>
          <p className="text-right tabular-nums"><strong className="text-2xl tracking-tight">{s.points}</strong><span className="hint block">points</span></p>
          <div className="bar col-span-2 col-start-3 h-1!" aria-hidden><span style={{ "--to": s.points / top } as any} /></div></li>)}
      </ol>
      <div className="grid gap-10 md:grid-cols-2">
        <section><h2 className="mb-3">How points work</h2><dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2">{[["Win a deal", rules.win], ["Help a colleague win a deal", rules.assist], ["Answer a chat someone else missed", rules.rescue], ["Cover a colleague's customer in time", rules.cover], ["Answer your own customer in time", rules.reply]].map(([k, v]) => <div key={k} className="contents"><dt>{k}</dt><dd className="text-right font-semibold tabular-nums">{v}</dd></div>)}</dl>
          <p className="hint mt-4 max-w-[52ch]">A win counts once per customer per day, and only if the customer wrote in. Covering counts when a chat was passed to you, once per chat per day. Answering a colleague&apos;s chat unasked counts as an ordinary answer, and ordinary replies stop counting after {REPLY_CAP} a day. If a deal is reopened, its points go. Awards: Top closer has the most wins, Best teammate helps most, and Fastest replies needs at least 20 answers.</p></section>
        <section><h2 className="mb-3">Past months</h2>{months.length ? <ul className="divide-y divide-line">{months.slice(0, 6).map((m) => <li key={m} className="py-3"><p className="font-semibold">{monthName(m, true)}</p>{past.filter((p) => p.month === m && (admin || rules.open_ranks || p.awards.length > 0)).map((p) => <p key={p.name} className="text-muted">{p.name}, {p.points} points{p.awards.length > 0 && `. ${p.awards.join(", ")}`}</p>)}</li>)}</ul> : <p className="text-muted">Results are saved here when {monthName(month)} ends.</p>}</section>
      </div>
    </Page>
  );
}
