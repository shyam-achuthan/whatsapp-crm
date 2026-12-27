import { HEADER, usedBy } from "@/lib/templates";
import { KeepFile } from "./view";
import { newTemplate, syncTemplates } from "@/app/actions/settings";
import { Empty } from "@/components/bits";
import { Form, RunButton } from "@/components/ui";
import { requireCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import type { Template } from "@/lib/types";
export const metadata = { title: "Templates" };
export default async function P() {
  const { ws } = await requireCtx("admin");
  const rows = await sql<Template[]>`select * from templates where workspace_id = ${ws.id} and status <> 'DELETED' order by name`, uses = await usedBy(sql, ws.id);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
      <section><div className="mb-3 flex items-center justify-between"><h2>Message templates</h2>{ws.wa_mode === "cloud" && <RunButton run={syncTemplates}>Sync from Meta</RunButton>}</div>
        {rows.length ? <ul className="card divide-y divide-line p-0!">{rows.map((t) => <li key={t.id} className="p-4"><div className="flex flex-wrap items-center gap-2"><strong className="break-all">{t.name}</strong><span className="tag">{t.language}</span><span className="tag">{t.category.toLowerCase()}</span><span className="tag">{t.status.toLowerCase()}</span></div><p className="mt-1 break-words whitespace-pre-wrap text-muted">{t.body}</p>{t.header ? <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><p className="hint min-w-0 flex-1">Opens with {HEADER[t.header]}. {t.file_name ? <>Uses <strong className="break-all">{t.file_name}</strong> unless you choose another.</> : "You choose it each time you send."}</p>
          <KeepFile id={t.id} header={t.header} name={t.file_name} uses={uses[t.id] ?? []} /></div> : !t.supported && <p className="hint">Can&apos;t be sent from here: it needs a header value or button values.</p>}</li>)}</ul> : <Empty title="No templates yet">Templates let you message people outside the 24-hour window and send broadcasts.</Empty>}</section>
      <section className="card"><h2 className="mb-4">New template</h2><Form action={newTemplate} submit={ws.wa_mode === "cloud" ? "Submit to Meta" : "Add template"} reset>
        <label className="field"><span>Name</span><input className="input" name="name" required pattern="[a-z0-9_]+" placeholder="weekend_sale" /><small>Lowercase letters, numbers and underscores.</small></label>
        <div className="grid grid-cols-2 gap-3"><label className="field"><span>Language</span><input className="input" name="language" defaultValue="en" required /></label><label className="field"><span>Category</span><select className="input" name="category"><option value="MARKETING">Marketing</option><option value="UTILITY">Utility</option></select></label></div>
        {ws.wa_mode === "cloud" ? <p className="hint">To open with a picture, video or document, create the template in WhatsApp Manager, then press Sync from Meta.</p> : <label className="field"><span>Opens with</span><select className="input" name="header"><option value="">Text only</option><option value="IMAGE">A picture</option><option value="VIDEO">A video</option><option value="DOCUMENT">A document</option></select></label>}
        <label className="field"><span>Message</span><textarea className="input" name="body" rows={5} required maxLength={1024} placeholder={"Hi {{1}}, our sale starts today. Reply STOP to opt out."} /><small>{"Use {{1}}, {{2}} for values that change."}</small></label></Form></section>
    </div>
  );
}
