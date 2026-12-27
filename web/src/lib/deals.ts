import type { Db } from "./db";
import { alertUsers, notify } from "./events";
import { UserError } from "./outbound";
import { dealSource } from "./sources";
import { emit } from "./outgoing-webhooks";

export const LOST_REASONS = ["Price", "No reply", "Chose someone else", "Not available", "Wrong time", "Not a real enquiry", "Other"] as const;
export interface DealRow { follow_up_note: string; renew_on: string | Date | null; id: string; workspace_id: string; contact_id: string; stage_id: string; title: string; value: string; owner_id: string | null; won_by: string | null; won_at: Date | null; lost_at: Date | null; was_won_at: Date | null; reopened_at: Date | null; follow_up_on: string | null }
interface Close { by?: string; wonBy?: string | null; helpers?: string[]; lostReason?: string; note?: string; /** The follow-up is still to be done after winning. */ keep?: boolean }

export const logDeal = (db: Db, d: { id: string; workspace_id: string }, kind: string, detail = "", by?: string, about?: { on: string | Date | null; delta: number }) =>
  db`insert into deal_events (workspace_id, deal_id, kind, detail, by_user, about, delta) values (${d.workspace_id}, ${d.id}, ${kind}, ${detail.slice(0, 500)}, ${by ?? null},
    ${about?.on instanceof Date ? db`(${about.on}::timestamptz at time zone (select timezone from workspaces where id = ${d.workspace_id}))::date` : (about?.on ?? null)}, ${about?.delta ?? null})`;

/** People who replied to this customer, or anyone else on the deal, in the last 30 days, most replies first. */
export const workedOn = (db: Db, wsId: string, contactId: string, dealId: string) => db<{ id: string; name: string; n: number }[]>`
  select u.id, u.name, count(*)::int as n from conversations v join messages x on x.conversation_id = v.id join users u on u.id = x.author_id join memberships m on m.user_id = u.id and m.workspace_id = v.workspace_id
  where v.contact_id in (select ${contactId}::uuid union all select contact_id from deal_people where deal_id = ${dealId}) and v.workspace_id = ${wsId} and x.direction = 'out' and x.sender = 'agent' and x.created_at > now() - interval '30 days' group by u.id order by n desc, max(x.created_at) desc limit 6`;

const names = async (db: Db, wsId: string, ids: string[], had: string[] = []) => {
  const rows = ids.length ? await db<{ id: string; name: string }[]>`select u.id, u.name from users u where u.id = any(${ids}::uuid[]) and (u.id = any(${had}::uuid[]) or exists (select 1 from memberships m where m.workspace_id = ${wsId} and m.user_id = u.id))` : [];
  if (rows.length < new Set(ids).size) throw new UserError("Choose people who are in this workspace.");
  return new Map(rows.map((r) => [r.id, r.name]));
};
/** Records who earned a won deal. The owner always counts as a helper when someone else closed it. */
export async function setCredit(db: Db, d: DealRow, wonBy: string | null, helpers: string[], by?: string) {
  const help = [...new Set([...helpers, ...(d.owner_id ? [d.owner_id] : [])])].filter((x) => x !== wonBy).slice(0, 4);
  // An owner who has left can't be credited, but shouldn't block the sale either.
  const here = new Set((await db`select user_id from memberships where workspace_id = ${d.workspace_id}`).map((r) => r.user_id as string));
  const kept = help.filter((x) => here.has(x) || helpers.includes(x));
  // Whoever already has credit keeps it, also after leaving.
  const had = [...(d.won_by ? [d.won_by] : []), ...(await db`select user_id from deal_helpers where deal_id = ${d.id}`).map((r) => r.user_id as string)];
  const who = await names(db, d.workspace_id, [...kept, ...(wonBy ? [wonBy] : [])], had);
  await db`update deals set won_by = ${wonBy} where id = ${d.id}`;
  await db`delete from deal_helpers where deal_id = ${d.id}`;
  for (const h of kept) await db`insert into deal_helpers (deal_id, user_id) values (${d.id}, ${h})`;
  const text = wonBy ? `${who.get(wonBy)}${kept.length ? `, helped by ${kept.map((h) => who.get(h)).join(" and ")}` : ""}` : "";
  await logDeal(db, d, "credit", text, by);
  return wonBy ? who.get(wonBy)! : null;
}

/** The single way a deal changes stage, so credit, history and webhooks can't be skipped. */
export async function moveTo(db: Db, dealId: string, stageId: string, wsId: string, c: Close = {}) {
  const [d] = await db<DealRow[]>`select * from deals where id = ${dealId} and workspace_id = ${wsId} for update`;
  const [s] = await db`select id, name, kind from stages where id = ${stageId} and workspace_id = ${wsId}`;
  if (!d || !s) throw new UserError("Deal not found.");
  if (d.stage_id === s.id && !(s.kind === "won" && !d.won_at)) return;
  const again = s.kind === "won" && !d.won_at && d.was_won_at && d.reopened_at && +d.reopened_at > Date.now() - 7 * 86_400_000 ? d.was_won_at : null;
  await db`update deals set stage_id = ${s.id}, moved_at = now(), won_at = ${s.kind === "won" ? (d.won_at ?? again ?? new Date()) : null}, lost_at = ${s.kind === "lost" ? new Date() : null}, was_won_at = coalesce(won_at, was_won_at), reopened_at = case when won_at is not null and ${s.kind !== "won"} then now() else reopened_at end,
    lost_reason = ${s.kind === "lost" ? c.lostReason || null : null}, follow_up_on = ${s.kind === "open" || (s.kind === "won" && c.keep) ? db`follow_up_on` : null}, follow_up_note = ${s.kind === "open" || (s.kind === "won" && c.keep) ? d.follow_up_note : ""}, renew_on = ${s.kind === "won" ? d.renew_on : null} where id = ${d.id}`;
  const [ct] = await db`select id, name, wa_id from contacts where id = ${d.contact_id}`;
  if (s.kind === "won") {
    await logDeal(db, d, "won", again ? `${s.name}, keeping its first date` : s.name, c.by, { on: d.won_at ?? again ?? new Date(), delta: d.won_at ? 0 : Number(d.value) });
    if (!d.won_at) {
      let wonBy = c.wonBy;
      if (wonBy === undefined) {
        const worked = await workedOn(db, wsId, d.contact_id, d.id);
        wonBy = (c.by && worked.some((w) => w.id === c.by) ? c.by : null) ?? d.owner_id ?? worked[0]?.id ?? null;
        if (wonBy && !(await db`select 1 from memberships where workspace_id = ${wsId} and user_id = ${wonBy}`).length) wonBy = null;
      }
      const winner = await setCredit(db, d, wonBy, c.helpers ?? [], c.by);
      const all = (await db`select user_id from memberships where workspace_id = ${wsId}`).map((r) => r.user_id as string);
      if (winner && !again) await alertUsers(db, wsId, undefined, all.filter((x) => x !== c.by), `${winner} won ${d.title}`);
    }
  } else {
    if (d.won_at) { await db`update deals set won_by = null where id = ${d.id}`; await db`delete from deal_helpers where deal_id = ${d.id}`; }
    await logDeal(db, d, d.won_at ? "reopened" : s.kind === "lost" ? "lost" : "moved", s.kind === "lost" ? [c.lostReason, c.note].filter(Boolean).join(": ") : s.name, c.by, d.won_at ? { on: d.won_at, delta: -Number(d.value) } : undefined);
  }
  await emit(db, wsId, "deal.moved", { deal_id: d.id, title: d.title, value: Number(d.value), stage: s.name, stage_kind: s.kind, contact_id: ct.id, name: ct.name, phone: ct.wa_id });
  await notify(db, wsId);
}
export async function createDeal(db: Db, o: { wsId: string; contactId: string; stageId: string; title: string; value?: number; by?: string; ownerId?: string | null }) {
  const [v] = o.ownerId ? [] : await db`select v.owner_id from conversations v join memberships m on m.workspace_id = v.workspace_id and m.user_id = v.owner_id where v.contact_id = ${o.contactId} order by v.last_message_at desc limit 1`;
  const [first] = await db`select id from stages where workspace_id = ${o.wsId} and kind = 'open' order by position limit 1`;
  const [s] = await db`select kind from stages where id = ${o.stageId} and workspace_id = ${o.wsId}`;
  if (!s) throw new UserError("Choose a stage.");
  // Deals added straight to Won or Lost still go through moveTo, which records credit.
  const [d] = await db<DealRow[]>`insert into deals (workspace_id, contact_id, stage_id, title, value, source, owner_id) values (${o.wsId}, ${o.contactId}, ${s.kind === "open" ? o.stageId : (first?.id ?? o.stageId)}, ${o.title}, ${o.value ?? 0}, ${dealSource(db, o.contactId)}, ${o.ownerId ?? v?.owner_id ?? null}) returning *`;
  await logDeal(db, d, "created", "", o.by);
  if (s.kind !== "open") await moveTo(db, d.id, o.stageId, o.wsId, { by: o.by });
  return d;
}
/** When a customer gets or changes owner, their open deals go along: those nobody owns, and those of the person who had the customer until now. A colleague's own deal with the same customer stays theirs. */
export async function dealsFollow(db: Db, contactId: string, ownerId: string, from: string | null, by?: string) {
  const rows = await db<DealRow[]>`update deals d set owner_id = ${ownerId} from stages s where s.id = d.stage_id and s.kind = 'open' and d.contact_id = ${contactId} and d.owner_id is distinct from ${ownerId} and (d.owner_id is null or d.owner_id = ${from}::uuid) returning d.*`;
  const [u] = await db`select name from users where id = ${ownerId}`;
  for (const d of rows) await logDeal(db, d, "owner", u.name, by);
}
