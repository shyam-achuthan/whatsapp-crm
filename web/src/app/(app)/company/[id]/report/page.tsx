import Link from "@/components/link";
import { notFound } from "next/navigation";
import { publishReport, withdrawReport } from "@/app/actions/agency";
import { Page } from "@/components/bits";
import { PrintButton } from "@/components/print";
import { ReportView } from "@/components/report";
import { Form, RunButton } from "@/components/ui";
import { requireAgency } from "@/lib/auth";
import { sql } from "@/lib/db";
import { thisMonth } from "@/lib/game";
import { buildReport, monthName, type Report } from "@/lib/report";
export const metadata = { title: "Brand report" };
export default async function ReviewReport({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string }> }) {
  await requireAgency();
  const { id } = await params, m = (await searchParams).m ?? "";
  const [w] = /^[0-9a-f-]{36}$/.test(id) && /^\d{4}-(0[1-9]|1[0-2])-01$/.test(m) ? await sql`select id, brand_name, timezone, currency from workspaces where id = ${id}` : [];
  if (!w || m > thisMonth(w.timezone)) notFound();
  const [saved] = await sql`select data, note from client_reports where workspace_id = ${id} and month = ${m}`;
  const over = m < thisMonth(w.timezone);
  return <Page title={`${w.brand_name}, ${monthName(m)}`} intro={<Link className="link print:hidden" href={`/company/${id}`}>Back to {w.brand_name}</Link>} actions={<PrintButton />}>
    <ReportView r={(saved?.data as Report) ?? (await buildReport(sql, id, w.timezone, m))} note={saved?.note} currency={w.currency} />
    <section className="card mt-8 max-w-2xl print:hidden">{over ? <><h2 className="mb-1">{saved ? "Update what the brand sees" : "Share with the brand"}</h2><p className="hint mb-4">{saved ? "Sharing again refreshes the numbers." : "Only their admins can open it."}</p>
      <Form action={publishReport} submit={saved ? "Share again" : "Share report"}><input type="hidden" name="id" value={id} /><input type="hidden" name="month" value={m} /><label className="field"><span>Your note</span><textarea className="input" name="note" rows={5} maxLength={4000} defaultValue={saved?.note} placeholder="What went well, what to change, and what you'll do next month" /></label></Form>
      {saved && <div className="mt-3"><RunButton className="btn btn-danger" confirm="Withdraw this report? The brand's admins can no longer open it." run={withdrawReport.bind(null, id, m)}>Withdraw</RunButton></div>}</> : <p>You can share this once the month is over and the numbers are final.</p>}</section>
  </Page>;
}
