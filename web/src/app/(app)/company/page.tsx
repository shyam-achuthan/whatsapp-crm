import { ArrowRight, Check } from "lucide-react";
import Link from "@/components/link";
import { openWorkspace } from "@/app/actions/auth";
import { createWorkspace } from "@/app/actions/settings";
import { Page } from "@/components/bits";
import { retryIncoming } from "@/app/actions/agency";
import { Form, LocalTime, RunButton } from "@/components/ui";
import { checklist, clients, problems } from "@/lib/agency";
import { requireAgency } from "@/lib/auth";
import { sql } from "@/lib/db";
import { disk, size } from "@/lib/disk";
import { KITS } from "@/lib/verticals";
import { Admins } from "./admins";
import pkg from "../../../../package.json";
export const metadata = { title: "Brands" };
export default async function Company() {
  const me = await requireAgency();
  const [space, admins] = await Promise.all([disk(), sql`select id, name, email, totp_at is not null as codes from users where is_agency_admin order by name`]);
  const [all, [sys]] = await Promise.all([clients(), sql`select (select extract(epoch from now() - at)::int from worker_heartbeat) as beat, (select at from app_state where name = 'backup') as backup, (select count(*)::int from jobs where status = 'pending' and run_at < now() - interval '5 minutes') as stuck, (select count(*)::int from jobs where status = 'failed' and kind in ('wa_change','media')) as lost`]);
  const running = sys.beat !== null && sys.beat < 60, stale = !sys.backup || +sys.backup < Date.now() - 48 * 3600_000;
  const todo = all.map((c) => ({ c, p: problems(c) })).filter((x) => x.p.length);
  return (
    <Page title="Brands" intro="Each brand has a separate workspace with its own branding, team, numbers and data." actions={<><Link className="btn" href="/company/people">People</Link><Link className="btn" href="/company/reports">Monthly reports</Link></>}>
      <dl className="mb-8 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line xl:grid-cols-4">
        <div className="bg-card p-4"><dt className="font-medium text-muted">Messages</dt><dd className={`mt-1 font-semibold ${!running || sys.stuck ? "text-bad" : ""}`}>{!running ? "Stopped" : sys.stuck ? `${sys.stuck} tasks are stuck` : "Being processed"}</dd><dd className="hint">{running ? "Checked just now" : "Run docker compose up -d worker"}</dd></div>
        <div className="bg-card p-4"><dt className="font-medium text-muted">Last backup</dt><dd className={`mt-1 font-semibold ${stale ? "text-bad" : ""}`}>{sys.backup ? <LocalTime at={sys.backup} mode="full" /> : "Never"}</dd><dd className="hint">{stale ? "Run ./scripts/backup.sh, and schedule it daily" : "Keep a copy on another machine"}</dd></div>
        <div className="bg-card p-4"><dt className="font-medium text-muted">Disk space</dt><dd className={`mt-1 font-semibold tabular-nums ${space?.low ? "text-bad" : ""}`}>{space ? `${size(space.free)} free` : "Unknown"}</dd><dd className="hint">{space?.low ? "Messages stop when it runs out" : space ? `of ${size(space.total)}` : ""}</dd></div>
        <div className="bg-card p-4"><dt className="font-medium text-muted">Version</dt><dd className="mt-1 font-semibold tabular-nums">{pkg.version}</dd><dd className="hint">Upgrade with ./scripts/upgrade.sh</dd></div>
      </dl>
      {sys.lost > 0 && <div className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#fbe9e5] px-4 py-3"><p><strong className="text-bad">{sys.lost} incoming {sys.lost === 1 ? "message or file was" : "messages or files were"} never processed.</strong> The cause is in the worker&apos;s log. Nothing is lost, so try again once it&apos;s fixed.</p><RunButton run={retryIncoming}>Try again</RunButton></div>}
      <section className="mb-8"><h2 className="mb-2">Needs attention</h2>{todo.length ? <ul className="stagger divide-y divide-line border-y border-line">{todo.flatMap(({ c, p }) => p.map((x) => <li key={c.id + x.text} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5"><span><strong>{c.brand_name}</strong> <span className="ml-1">{x.text}</span></span>{x.to ? <form action={openWorkspace.bind(null, c.id, x.to)}><button className="btn">Open<ArrowRight size={16} aria-hidden /></button></form> : <Link className="btn" href={`/company/${c.id}`}>Change limit</Link>}</li>))}</ul> : <p className="flex items-center gap-2 text-muted"><Check size={18} aria-hidden className="text-good" />Every brand is running normally.</p>}</section>
      <div className="grid items-start gap-8 xl:grid-cols-[1fr_320px]">
        <section className="card overflow-x-auto p-0!"><table className="table"><thead><tr><th>Brand</th><th>Setup</th><th className="text-right!">Late now</th><th className="text-right!">Chats, 30 days</th><th className="text-right!">Paid messages this month</th><th>AI this month</th><th><span className="sr-only">Open</span></th></tr></thead><tbody className="tabular-nums">{all.map((c) => { const l = checklist(c), done = l.filter((x) => x.done).length; return <tr key={c.id}>
          <td><Link className="link whitespace-nowrap" href={`/company/${c.id}`}>{c.brand_name}</Link><span className="hint block whitespace-nowrap">{!c.active ? "Suspended" : c.wa_mode === "cloud" ? `${c.numbers} ${c.numbers === 1 ? "number" : "numbers"}` : "Simulator"}, {c.people} {c.people === 1 ? "person" : "people"}</span></td>
          <td className="whitespace-nowrap">{done === l.length ? "Complete" : `${done} of ${l.length}`}</td><td className={`text-right ${c.late ? "font-semibold text-bad" : ""}`}>{c.late}</td><td className="text-right">{c.chats.toLocaleString("en")}</td>
          <td className="text-right">{c.paid.toLocaleString("en")}</td>
          <td className="min-w-32">{c.ai_cap ? <><span className="bar block" aria-hidden><span style={{ "--to": Math.min(1, c.tokens / c.ai_cap) } as any} /></span><span className="hint">{Math.floor((c.tokens / c.ai_cap) * 100)}% of limit</span></> : <>{Math.round(c.tokens).toLocaleString("en")}<span className="hint block">tokens, no limit</span></>}</td>
          <td className="py-1.5!"><form action={openWorkspace.bind(null, c.id, "/dashboard")} className="flex justify-end"><button className="btn" aria-label={`Open ${c.brand_name}`}>Open</button></form></td></tr>; })}</tbody></table></section>
        <div className="flex flex-col gap-8"><section className="card"><h2 className="mb-4">Add a brand</h2><Form action={createWorkspace} submit="Create workspace" reset>
          <label className="field"><span>Brand name</span><input className="input" name="name" required placeholder="Sunrise Clinic" /></label>
          <label className="field"><span>Sign-in name</span><input className="input" name="slug" required pattern="[a-z0-9\-]{2,40}" placeholder="sunrise" /><small>Lowercase letters, numbers and dashes.</small></label>
          <label className="field"><span>Starter kit</span><select className="input" name="vertical">{Object.entries(KITS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}{all.length > 0 && <optgroup label="Copy the setup of a brand">{all.map((c) => <option key={c.id} value={`copy:${c.id}`}>{c.brand_name}</option>)}</optgroup>}</select><small>A kit adds stages, rules and common questions. A copy brings groups, hours, stages, topics and rules, but never people, customers, answers, keys or tools.</small></label>
          <label className="field"><span>AI limit, tokens per month</span><input className="input" name="cap" inputMode="numeric" placeholder="No limit" /><small>At the limit, customers get saved answers or a person. Leave it empty for no limit.</small></label>
          <label className="field"><span>Brand colour</span><input type="color" name="color" defaultValue="#0b7a5b" className="h-10 w-16" /></label></Form></section>
        <Admins list={admins.map((u) => ({ id: u.id, name: u.name, email: u.email, codes: u.codes }))} me={me.id} /></div>
      </div>
    </Page>
  );
}
