import type { Db } from "./db";
/** What Meta sends with the first message after someone taps an ad or post. */
export function readReferral(m: any) {
  const r = m?.referral;
  if (!r || typeof r !== "object") return null;
  const s = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
  const kind = r.source_type === "ad" ? "ad" : "post", headline = s(r.headline, 200) ?? s(r.body, 80), id = s(r.source_id, 100);
  return { kind, source_id: id, headline, url: s(r.source_url, 1000), click_id: s(r.ctwa_clid, 500), label: `${kind === "ad" ? "Ad" : "Post"}: ${headline ?? id ?? "unnamed"}`.slice(0, 80) };
}
/** Keeps every click. The first one names where the customer came from; it never overwrites what is already known. */
export async function saveReferral(db: Db, wsId: string, contactId: string, messageId: string, r: NonNullable<ReturnType<typeof readReferral>>) {
  await db`insert into referrals (workspace_id, contact_id, message_id, label, kind, source_id, headline, url, click_id) values (${wsId}, ${contactId}, ${messageId}, ${r.label}, ${r.kind}, ${r.source_id}, ${r.headline}, ${r.url}, ${r.click_id})`;
  await db`update contacts set lead_source = ${r.label}, lead_auto = true where id = ${contactId} and lead_source = '' and created_at > now() - interval '1 day'`;
}
/** A deal belongs to the ad tapped in the week before it, or else to where the customer first came from. */
export const dealSource = (db: Db, contactId: string) => db`coalesce((select label from referrals where contact_id = ${contactId} and at > now() - interval '7 days' order by at desc limit 1), (select lead_source from contacts where id = ${contactId}), '')`;

export interface SourceRow { source: string; enquiries: number; won: number; value: number; spend: number | null }
export async function sourceReport(db: Db, wsId: string, tz: string, month: string): Promise<SourceRow[]> {
  const a = db`(${month}::date::timestamp at time zone ${tz})`, z = db`((${month}::date + interval '1 month') at time zone ${tz})`;
  const rows = await db<SourceRow[]>`with e as (select lead_source as source, count(*)::int as n from contacts c where workspace_id = ${wsId} and created_at >= ${a} and created_at < ${z} and exists (select 1 from conversations v where v.contact_id = c.id and (v.last_inbound_at is not null or c.lead_at is not null)) group by 1),
    d as (select source, count(*)::int as won, sum(value)::float8 as value from deals where workspace_id = ${wsId} and won_at >= ${a} and won_at < ${z} group by 1), s as (select source, amount::float8 as spend from ad_spend where workspace_id = ${wsId} and month = ${month}::date)
    select source, coalesce(e.n, 0) as enquiries, coalesce(d.won, 0) as won, coalesce(d.value, 0) as value, s.spend from e full join d using (source) full join s using (source) order by (source = ''), value desc, enquiries desc, source`;
  return rows.map((r) => ({ ...r }));
}
