import Link from "@/components/link";
import { Empty, Page } from "@/components/bits";
import { PrintButton } from "@/components/print";
import { ReportView } from "@/components/report";
import { requireCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import { monthName, type Report } from "@/lib/report";
export const metadata = { title: "Monthly reports" };
export default async function Reports({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { ws } = await requireCtx("admin"), { m } = await searchParams;
  const all = await sql`select month::text as month, data, note from client_reports where workspace_id = ${ws.id} order by month desc limit 24`;
  const cur = all.find((r) => r.month === m) ?? all[0];
  if (!cur) return <Page title="Monthly reports"><Empty title="No reports yet">Your monthly report appears here once it has been reviewed and shared.</Empty></Page>;
  return <Page title={monthName(cur.month)} intro={`Monthly report for ${ws.brand_name}`} actions={<PrintButton />}>
    {all.length > 1 && <nav aria-label="Months" className="mb-6 flex flex-wrap gap-1.5 print:hidden">{all.map((r) => <Link key={r.month} href={`/reports?m=${r.month}`} aria-current={r === cur ? "page" : undefined} className={`btn ${r === cur ? "bg-sand!" : ""}`}>{monthName(r.month)}</Link>)}</nav>}
    <ReportView r={cur.data as Report} note={cur.note} currency={ws.currency} />
  </Page>;
}
