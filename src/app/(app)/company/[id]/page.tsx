import { brainName, modelFor } from "@/lib/brains";
import { ArrowRight, Check, Circle } from "lucide-react";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { saveAiCap, saveModules } from "@/app/actions/agency";
import { openWorkspace } from "@/app/actions/auth";
import { setWorkspaceActive } from "@/app/actions/settings";
import { Page } from "@/components/bits";
import { CopyField, Form, LocalTime, RunButton } from "@/components/ui";
import { checklist, clients } from "@/lib/agency";
import { requireAgency } from "@/lib/auth";
import { sql } from "@/lib/db";
import { thisMonth } from "@/lib/game";
import { size } from "@/lib/takeout";
import { CloseClient } from "./close";
import { MODULES, stillRunning } from "@/lib/modules";
import { monthName, shiftMonth } from "@/lib/report";
export const metadata = { title: "One brand" };
export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAgency();
  const { id } = await params;
  const [c] = /^[0-9a-f-]{36}$/.test(id) ? await clients(sql, id) : [];
  if (!c) notFound();
  const list = checklist(c), shared = new Map((await sql`select month::text as month, published_at from client_reports where workspace_id = ${id}`).map((r) => [r.month, r.published_at]));
  const now = thisMonth(c.timezone), first = thisMonth(c.timezone, c.created_at), months = Array.from({ length: 6 }, (_, i) => shiftMonth(now, -i)).filter((m) => m >= first);
  const [{ hidden }] = await sql<{ hidden: string[] }[]>`select hidden from workspaces where id = ${id}`, running = await stillRunning(sql, id), big = await size(sql, id);
  const each = c.ai_replies ? c.tokens / c.ai_replies : 0;
  return (
    <Page title={c.brand_name} intro={<Link className="link" href="/company">All brands</Link>} actions={<><Link className="btn" href={`/company/people?q=${encodeURIComponent(c.brand_name)}`}>People</Link><form action={openWorkspace.bind(null, c.id, "/dashboard")}><button className="btn btn-brand">Open workspace</button></form>{c.active ? <RunButton className="btn btn-danger" label="Suspend brand" confirm={`Suspend ${c.brand_name}? Their team can't sign in and messages stop. No data is deleted.`} run={setWorkspaceActive.bind(null, c.id, false)}>Suspend</RunButton> : <RunButton run={setWorkspaceActive.bind(null, c.id, true)}>Reactivate</RunButton>}</>}>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6"><section className="card"><h2>Going live</h2><p className="hint mb-3">{list.filter((x) => x.done).length} of {list.length} done</p><ul className="divide-y divide-line">{list.map((x) => <li key={x.label} className="flex min-h-12 items-center justify-between gap-3 py-1"><span className={`flex items-center gap-2.5 ${x.done ? "text-muted" : "font-medium"}`}>{x.done ? <Check size={18} className="text-good" aria-label="Done" /> : <Circle size={18} className="text-muted" aria-label="To do" />}{x.label}</span>{!x.done && <form action={openWorkspace.bind(null, c.id, x.to)}><button className="btn" aria-label={x.label}>Do it<ArrowRight size={16} aria-hidden /></button></form>}</li>)}</ul></section>
          <section className="card"><h2 className="mb-1">What their team sees</h2><p className="hint mb-3">Hide what they don&apos;t use to keep the menu short. Hiding a page doesn&apos;t stop it. You can still open every page yourself.</p>
            <Form action={saveModules}><input type="hidden" name="id" value={c.id} /><ul className="divide-y divide-line border-y border-line">{MODULES.map(([k, l]) => { const on = running[k], off = hidden.includes(k); return <li key={k}><label className="flex min-h-12 cursor-pointer items-center gap-3 py-2"><input type="checkbox" name="show" value={k} defaultChecked={!off} /><span><span className="font-medium">{l}</span>{on && <span className={`block ${off ? "font-medium text-bad" : "hint"}`}>{off ? `Hidden, but: ${on.text.replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase())}` : on.text}</span>}</span></label></li>; })}</ul></Form>
            {hidden.some((k) => running[k as keyof typeof running]) && <div className="mt-4 flex flex-wrap gap-2">{hidden.map((k) => { const on = running[k as keyof typeof running]; return on && <form key={k} action={openWorkspace.bind(null, c.id, on.to)}><button className="btn">Check {MODULES.find(([m]) => m === k)![1].toLowerCase()}<ArrowRight size={16} aria-hidden /></button></form>; })}</div>}</section></div>
        <div className="flex flex-col gap-6">
          <section className="card"><h2 className="mb-1">AI limit</h2><p className="hint mb-4">{Math.round(c.tokens).toLocaleString("en")} tokens used this month{each ? `, about ${Math.round(each).toLocaleString("en")} per answer` : ""}. {c.own_key || (c.ai_provider === "claude" && process.env.ANTHROPIC_API_KEY) ? `${brainName({ provider: c.ai_provider, model: modelFor({ ...c, ai_key_enc: null }) })} answers, billed to ${c.own_key ? "the brand's own key" : "your key"}.` : "No AI key is set, so only saved answers are sent."}</p>
            <Form action={saveAiCap}><input type="hidden" name="id" value={c.id} /><label className="field"><span>Tokens per month</span><input className="input" name="cap" inputMode="numeric" defaultValue={c.ai_cap?.toLocaleString("en") ?? ""} placeholder="No limit" /><small>Their admins are told at 80%. At the limit, customers get saved answers or a person until next month.</small></label></Form></section>
          <section className="card"><h2 className="mb-1">Monthly reports</h2><p className="hint mb-3">Check the numbers and add your note before the brand sees it.</p><ul className="divide-y divide-line">{months.map((m) => <li key={m} className="flex min-h-12 items-center justify-between gap-3 py-1"><span>{monthName(m)}<span className="hint block">{m === now ? "In progress" : shared.has(m) ? <>Shared <LocalTime at={shared.get(m)} mode="full" /></> : "Not shared"}</span></span><Link className="btn" href={`/company/${c.id}/report?m=${m}`}>{m === now || shared.has(m) ? "View" : "Review"}</Link></li>)}</ul></section>
          <section className="card"><CopyField label="Sign-in address" value={`${process.env.APP_URL || "http://localhost:3200"}/login?w=${c.slug}`} />{c.domain && <div className="mt-4"><CopyField label="Their own address" value={`https://${c.domain}/login`} /><p className="hint mt-2">Works once the domain points to this server.</p></div>}</section>
          <section className="card"><h2 className="mb-1">If they leave</h2><p className="hint mb-4">{big.contacts.toLocaleString("en")} contacts, {big.messages.toLocaleString("en")} messages and {big.people} people. The export has all of it as spreadsheets, with their photos and files. Passwords and keys are left out.</p>
            <div className="flex flex-wrap gap-2"><a className="btn" href={`/api/takeout/${c.id}`}>Export everything</a>{!c.active && <CloseClient id={c.id} name={c.brand_name} />}</div>{c.active && <p className="hint mt-3">To delete a brand, suspend them first.</p>}</section>
        </div>
      </div>
    </Page>
  );
}
