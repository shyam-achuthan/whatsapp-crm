import Link from "@/components/link";
import { Empty, Page } from "@/components/bits";
import { LocalTime } from "@/components/ui";
import { requireModule } from "@/lib/auth";
import { sql } from "@/lib/db";
import { describe } from "./describe";
import { Controls } from "./view";
export const metadata = { title: "Broadcasts" };

const LABEL: Record<string, string> = { scheduled: "Scheduled", running: "Sending", paused: "Paused", completed: "Sent", canceled: "Canceled" };
export default async function Broadcasts() {
  const { ws } = await requireModule("broadcasts", "admin");
  const rows = await sql`select b.*, t.name as template, s.* from broadcasts b join templates t on t.id = b.template_id
    left join lateral (select count(*)::int as total, count(*) filter (where m.status in ('sent','delivered','read'))::int as sent, count(*) filter (where m.status in ('delivered','read'))::int as delivered,
      count(*) filter (where m.status = 'read')::int as read, count(*) filter (where m.status = 'failed')::int as failed, count(*) filter (where r.skipped is not null or m.status = 'canceled')::int as skipped
      from broadcast_recipients r left join messages m on m.id = r.message_id where r.broadcast_id = b.id) s on true
    where b.workspace_id = ${ws.id} order by b.created_at desc limit 100`;
  return (
    <Page title="Broadcasts" intro="One approved message to many people who agreed to hear from you." actions={<Link className="btn btn-brand" href="/broadcasts/new">New broadcast</Link>}>
      {!rows.length ? <Empty title="No broadcasts yet">Send an offer or update to opted-in contacts and watch deliveries here.</Empty> :
        <div className="card overflow-x-auto p-0!"><table className="table"><thead><tr><th>Broadcast</th><th>Status</th><th>Sent</th><th>Delivered</th><th>Read</th><th>Failed</th><th>Skipped</th><th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody className="tabular-nums">{rows.map((b) => <tr key={b.id}><td><Link className="link" href={`/broadcasts/${b.id}`}>{b.name}</Link><div className="hint">{b.template} · {describe({ ...b.filter, tags: b.audience_tags })} · <LocalTime at={b.scheduled_at} mode="full" /></div></td><td>{b.resume_at ? <>Continues <LocalTime at={b.resume_at} mode="full" /></> : (b.holding !== null && b.status === "scheduled" ? "Waiting for your team" : LABEL[b.status])}{b.problem && <span className="block max-w-56 text-bad">{b.problem}</span>}</td><td>{b.sent}</td><td>{b.delivered}</td><td>{b.read}{b.delivered > 0 && <span className="text-muted"> ({Math.round((b.read / b.delivered) * 100)}%)</span>}</td><td>{b.failed}</td><td>{b.skipped}</td><td className="py-1!"><Controls holding={b.holding !== null} id={b.id} status={b.status} /></td></tr>)}</tbody></table></div>}
    </Page>
  );
}
