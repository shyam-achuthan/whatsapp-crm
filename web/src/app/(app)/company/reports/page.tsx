import Link from "@/components/link";
import { notFound } from "next/navigation";
import { Empty, Page } from "@/components/bits";
import { requireAgency } from "@/lib/auth";
import { sql } from "@/lib/db";
import { thisMonth } from "@/lib/game";
import { buildReport, monthName, shiftMonth, type Report } from "@/lib/report";
import { ReportList, type Row } from "./view";
export const metadata = { title: "Reports for brands" };

/** Every brand's month in one place, so the first of the month is one sitting, not fifteen visits. */
export default async function AllReports({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  await requireAgency();
  const last = shiftMonth(thisMonth("UTC"), -1), asked = (await searchParams).m;
  // Last month is the one to share. When every brand is newer than that, this month is the only one with anything in it.
  const m = asked ?? ((await sql`select 1 from workspaces where active and created_at < (${last}::date + interval '1 month') limit 1`).length ? last : shiftMonth(last, 1));
  if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(m) || m > shiftMonth(last, 1)) notFound();
  const all = await sql<{ id: string; brand_name: string; timezone: string; currency: string; data: Report | null; note: string | null; published_at: Date | null }[]>`select w.id, w.brand_name, w.timezone, w.currency, r.data, r.note, r.published_at from workspaces w left join client_reports r on r.workspace_id = w.id and r.month = ${m}
    where w.active and (w.created_at < (${m}::date + interval '1 month') or r.month is not null) order by w.brand_name`;
  const rows: Row[] = [];
  // Four at a time, so opening this page never crowds out the people answering customers.
  for (let i = 0; i < all.length; i += 4) rows.push(...(await Promise.all(all.slice(i, i + 4).map(async (w) => {
    const { now, before } = w.data ?? (await buildReport(sql, w.id, w.timezone, m));
    return { id: w.id, name: w.brand_name, currency: w.currency, now, before, note: w.note ?? "", shared: w.published_at, over: m < thisMonth(w.timezone) };
  }))));
  return <Page title={`Reports for ${monthName(m)}`} intro={<Link className="link" href="/company">All brands</Link>} actions={<nav aria-label="Month" className="flex gap-2"><Link className="btn" href={`/company/reports?m=${shiftMonth(m, -1)}`}>{monthName(shiftMonth(m, -1))}</Link>{m <= last && <Link className="btn" href={`/company/reports?m=${shiftMonth(m, 1)}`}>{monthName(shiftMonth(m, 1))}</Link>}</nav>}>
    {rows.length ? <ReportList key={m} month={m} rows={rows} /> : <Empty title="No brands that month">Reports start with the month a brand was added.</Empty>}
  </Page>;
}
