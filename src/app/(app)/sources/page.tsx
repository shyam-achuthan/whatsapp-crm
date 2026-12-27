import Link from "@/components/link";
import { Empty, money, Page } from "@/components/bits";
import { requireModule } from "@/lib/auth";
import { sql } from "@/lib/db";
import { thisMonth } from "@/lib/game";
import { monthName, shiftMonth } from "@/lib/report";
import { sourceReport } from "@/lib/sources";
import { SpendButton } from "./spend";
export const metadata = { title: "Where customers come from" };
export default async function Sources({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { ws } = await requireModule("sources", "admin"), now = thisMonth(ws.timezone), q = (await searchParams).m ?? "", m = /^\d{4}-(0[1-9]|1[0-2])-01$/.test(q) && q <= now ? q : now;
  const rows = await sourceReport(sql, ws.id, ws.timezone, m), all = rows.reduce((a, r) => a + r.enquiries, 0), known = all - (rows.find((r) => !r.source)?.enquiries ?? 0), cost = (r: { spend: number | null }, n: number) => (r.spend === null || !n ? "" : money(Math.round(r.spend / n), ws.currency));
  return <Page title="Where customers come from" intro="Ads and posts that open WhatsApp are filled in for you. For everyone else, set it on the contact." actions={<><Link className="btn" href={`/sources?m=${shiftMonth(m, -1)}`}>{monthName(shiftMonth(m, -1))}</Link>{m < now && <Link className="btn" href={`/sources?m=${shiftMonth(m, 1)}`}>{monthName(shiftMonth(m, 1))}</Link>}</>}>
    <h2 className="mb-1 text-xl!">{monthName(m)}</h2><p className="mb-4 text-muted">{all ? `${known} of ${all} new customers have a known source.` : "No new customers yet this month."}</p>
    {!rows.length ? <Empty title="Nothing to compare yet">New customers and won deals show up here, grouped by source.</Empty> : <section className="card overflow-x-auto p-0!"><table className="table"><thead><tr><th>Source</th><th className="text-right!">New customers</th><th className="text-right!">Deals won</th><th className="text-right!">Value won</th><th className="text-right!">Spent</th><th className="text-right!">Per customer</th><th className="text-right!">Per deal</th></tr></thead><tbody className="tabular-nums">{rows.map((r) => <tr key={r.source}><td className={r.source ? "font-medium" : "text-muted"}>{r.source || "Unknown"}</td><td className="text-right">{r.enquiries}</td><td className="text-right">{r.won}</td><td className="text-right">{money(r.value, ws.currency)}</td><td className="py-1! text-right">{r.source && <SpendButton source={r.source} month={m} amount={r.spend} label={r.spend === null ? "Add" : money(r.spend, ws.currency)} />}</td><td className="text-right">{cost(r, r.enquiries)}</td><td className="text-right">{cost(r, r.won)}</td></tr>)}</tbody></table></section>}
    <p className="hint mt-4 max-w-[70ch]">A deal is credited to the ad tapped in the week before it was opened, or else to where the customer first came from. Deals can be won in a later month than the customer first wrote.</p>
  </Page>;
}
