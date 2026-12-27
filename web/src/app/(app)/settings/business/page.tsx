import { deleteQuickReply, saveBusiness, saveQuickReply } from "@/app/actions/settings";
import { Form, RunButton } from "@/components/ui";
import { requireCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import { Stages } from "./view";
export const metadata = { title: "Business" };
export default async function P() {
  const { ws } = await requireCtx("admin");
  const stages = await sql<{ id: string; name: string; kind: string }[]>`select id, name, kind from stages where workspace_id = ${ws.id} order by position`;
  const quick = await sql`select * from quick_replies where workspace_id = ${ws.id} order by shortcut`;
  const hour = (h: number) => `${String(h).padStart(2, "0")}:00`;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="card"><h2 className="mb-4">Hours and sending</h2><Form action={saveBusiness}>
        <div className="grid grid-cols-2 gap-3"><label className="field"><span>Opens</span><select className="input" name="hours_start" defaultValue={ws.hours_start}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hour(h)}</option>)}</select></label><label className="field"><span>Closes</span><select className="input" name="hours_end" defaultValue={ws.hours_end}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h + 1}>{hour(h + 1)}</option>)}</select></label><p className="hint col-span-2 -mt-1">If you close after midnight, choose that hour. 11:00 to 01:00 works.</p></div>
        <fieldset><legend className="font-semibold">Working days</legend><div className="flex flex-wrap gap-x-4 gap-y-1">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d, i) => <label key={d} className="flex min-h-10 items-center gap-1.5"><input type="checkbox" name="day" value={i} defaultChecked={ws.work_days.includes(i)} />{d}</label>)}</div></fieldset>
        <div className="grid grid-cols-2 gap-3"><label className="field"><span>Time zone</span><input className="input" name="timezone" required defaultValue={ws.timezone} /></label><label className="field"><span>Currency</span><input className="input" name="currency" required maxLength={3} defaultValue={ws.currency} /></label></div>
        <label className="field max-w-60"><span>Country code</span><input className="input" name="dial_code" inputMode="numeric" maxLength={5} defaultValue={ws.dial_code} placeholder="91" /><small>Added to phone numbers typed or imported without one.</small></label>
        <label className="field"><span>Broadcast speed (messages per second)</span><input className="input" type="number" name="send_rate" min={1} max={80} defaultValue={ws.send_rate} /></label>
        <label className="field"><span>What customers write about</span><input className="input" name="reasons" defaultValue={ws.reasons.join(", ")} maxLength={400} /><small>Up to 12, separated by commas. Shown after closing a chat, for one optional tap. Leave empty to turn it off.</small></label>
        <label className="flex items-center gap-2"><input type="checkbox" name="auto_create_deal" defaultChecked={ws.auto_create_deal} />Add each new enquiry to the pipeline</label></Form></section>
      <section className="card"><h2 className="mb-4">Pipeline stages</h2><Stages stages={stages} /></section>
      <section className="card"><h2 className="mb-1">Quick replies</h2><p className="hint mb-3">Type / in a chat to use them.</p><ul className="mb-4 divide-y divide-line">{quick.map((q) => <li key={q.id} className="flex items-start justify-between gap-3 py-2"><div className="min-w-0"><strong>/{q.shortcut}</strong><p className="break-words text-muted">{q.body}</p>{q.file && <a className="link" href={`/api/saved/${q.id}`}>{q.file_name}</a>}</div><RunButton run={deleteQuickReply.bind(null, q.id)}>Delete</RunButton></li>)}</ul>
        <Form action={saveQuickReply} submit="Add quick reply" reset><label className="field"><span>Shortcut</span><input className="input" name="shortcut" required placeholder="price" /></label><label className="field"><span>Reply</span><textarea className="input" name="body" rows={3} required /></label><label className="field"><span>File</span><input className="input" name="file" type="file" /><small>Optional, such as your price list. To replace it, add the same shortcut again with the new file.</small></label></Form></section>
    </div>
  );
}
