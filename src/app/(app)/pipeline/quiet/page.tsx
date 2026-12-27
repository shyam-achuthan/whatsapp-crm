import Link from "@/components/link";
import { Empty, Page } from "@/components/bits";
import { cloak, seesDeal } from "@/lib/access";
import { can, requireModule } from "@/lib/auth";
import { sql } from "@/lib/db";
import { Period } from "@/components/period";
import { readView, spanText, viewUrl } from "@/lib/period";
import { inSpan, todayIn } from "@/lib/pipeline";
import { QUIET, quietDays } from "@/lib/quiet";
import { Quiet, type Stuck } from "./view";
export const metadata = { title: "Needs a next step" };

const MOST = 200;
/** Open deals that nothing will happen to by itself: a follow-up that passed, or no plan and a week of silence. */
export default async function P({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireModule("pipeline"), { ws, user } = ctx, read = readView(await searchParams, todayIn(ws.timezone)), { who } = read, boss = can(ctx.role, "admin") || ctx.leads.length > 0;
  // These deals are all open, so none has a date it was won or lost.
  const { span, ...v } = { ...read, view: "board" as const, q: "", by: read.by === "closed" ? ("added" as const) : read.by };
  const person = !boss || who === "mine" ? user.id : /^[0-9a-f-]{36}$/.test(who) ? who : null;
  const [rows, people] = await Promise.all([
    sql<Stuck[]>`select * from (select d.id, d.title, d.value, d.owner_id, coalesce(o.name, 'No owner') as owner, s.name as stage, d.follow_up_on::text as due, (now() at time zone ${ws.timezone})::date - d.follow_up_on as late, d.follow_up_note as note, ${quietDays(sql)} as quiet, c.name, c.username, c.wa_id
      from deals d join stages s on s.id = d.stage_id join contacts c on c.id = d.contact_id left join users o on o.id = d.owner_id where d.workspace_id = ${ws.id} and s.kind = 'open' and ${seesDeal(ctx)} and ${inSpan({ ...v, span }, ws.timezone)} ${person ? sql`and d.owner_id = ${person}` : who === "none" ? sql`and d.owner_id is null` : sql``}) d
      where late > 0 or (due is null and quiet >= ${QUIET}) order by owner_id is not null, owner, greatest(late, quiet) desc limit ${MOST + 1}`,
    boss ? sql<{ id: string; name: string }[]>`select u.id, u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} order by u.name` : Promise.resolve([]),
  ]);
  return <Page title="Needs a next step" intro="Open deals with a follow-up that has passed, or no plan and nothing from either side for a week. Automatic messages don't count." actions={<Link className="btn" href={viewUrl(v)}>Back to the board</Link>}>
    <div className="mb-6 flex flex-wrap items-center gap-2"><Period v={v} path="/pipeline/quiet" bases={["added", "due"]} />{span && <span className="text-muted">{v.by === "due" ? "Follow-up" : "Added"} {spanText(span)}</span>}</div>
    {rows.length ? <Quiet rows={cloak(ctx, rows.slice(0, MOST))} more={rows.length > MOST} people={people} currency={ws.currency} /> : span ? <Empty title="Nothing in these dates needs a next step">Choose other dates to see more.</Empty> : <Empty title="Every open deal has a next step">Deals show up here when a follow-up passes or a week goes by in silence.</Empty>}
  </Page>;
}
