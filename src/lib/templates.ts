import { MAX_UPLOAD, saveFile, sniffImage } from "./storage";
import { UserError, type Attached } from "./outbound";
import { alertAdmins } from "./routing";
import { sql, type Db } from "./db";
import type { Template, Workspace } from "./types";
import { countVars } from "./util";
import { listTemplates, type MetaTemplate } from "./whatsapp";

/** The file for a template that opens with one. Checked by content, because Meta refuses the wrong kind only after it was sent. */
export async function headerFile(wsId: string, t: Pick<Template, "header" | "file">, x: unknown): Promise<Attached | undefined> {
  // Nothing chosen: the file kept with the template goes, if there is one.
  if (!t.header || (t.file && !(x instanceof File && x.size))) return undefined;
  const what = HEADER[t.header];
  if (!(x instanceof File) || !x.size) throw new UserError(`This template starts with ${what}. Choose the file to send.`);
  if (x.size > MAX_UPLOAD) throw new UserError("Files can be up to 16 MB.");
  const data = new Uint8Array(await x.arrayBuffer()), seen = sniffImage(data), head = Buffer.from(data.subarray(0, 12)).toString("latin1");
  // iPhone photos and .mov videos have the same outer shape as MP4, but WhatsApp doesn't play them.
  const video = head.slice(4, 8) === "ftyp" && !/^(qt|hei|hev|mif|msf|avi)/.test(head.slice(8));
  if (t.header === "IMAGE" && seen !== "image/jpeg" && seen !== "image/png") throw new UserError("Choose a JPG or PNG picture.");
  if (t.header === "IMAGE" && x.size > 5 * 1024 * 1024) throw new UserError("WhatsApp images can be up to 5 MB.");
  if (t.header === "VIDEO" && !video) throw new UserError("Choose an MP4 video.");
  if (t.header === "DOCUMENT" && !head.startsWith("%PDF-")) throw new UserError("Choose a PDF. Other documents may not arrive in a template.");
  return { file: await saveFile(wsId, data), mime: t.header === "IMAGE" ? seen! : t.header === "VIDEO" ? "video/mp4" : "application/pdf", name: x.name.slice(0, 200) };
}
export const HEADER = { IMAGE: "a picture", VIDEO: "a video", DOCUMENT: "a document" };

/** Copies Meta's list. Says so when one was approved, or stopped working, because Meta decides that on its own time. */
export async function pullTemplates(ws: Workspace, list?: MetaTemplate[]) {
  list ??= await listTemplates(ws);
  const before = new Map((await sql`select name || '/' || language as k, status from templates where workspace_id = ${ws.id}`).map((r) => [r.k as string, r.status as string]));
  for (const t of list) {
    const body = t.components.find((c) => c.type === "BODY")?.text ?? "";
    // Templates that need header or button values are listed but not selectable. One that opens with a file is, wherever a person can choose the file.
    const named = /\{\{\s*[a-z_]/i.test(body);
    const needsMore = t.components.some((c) => (c.type === "HEADER" && (!["TEXT", "IMAGE", "VIDEO", "DOCUMENT"].includes(c.format) || /\{\{/.test(c.text ?? ""))) || (c.type === "BUTTONS" && c.buttons?.some((b: any) => /\{\{/.test(b.url ?? "") || ["OTP", "COPY_CODE", "FLOW", "CATALOG", "MPM"].includes(b.type))));
    const ok = !!body && !named && !needsMore && ["MARKETING", "UTILITY"].includes(t.category);
    const media = t.components.find((c) => c.type === "HEADER" && ["IMAGE", "VIDEO", "DOCUMENT"].includes(c.format))?.format ?? null;
    // Replies are matched to a button by its place, so only templates made of quick replies count.
    const bs = t.components.find((c) => c.type === "BUTTONS")?.buttons ?? [], quick = bs.every((b: any) => b.type === "QUICK_REPLY") ? bs.map((b: any) => String(b.text)) : [];
    await sql`insert into templates (workspace_id, name, language, category, status, body, variable_count, supported, buttons, header) values (${ws.id}, ${t.name}, ${t.language}, ${t.category}, ${t.status}, ${body}, ${countVars(body)}, ${ok && !media}, ${quick}, ${ok ? media : null})
      on conflict (workspace_id, name, language) do update set category = excluded.category, status = excluded.status, body = excluded.body, variable_count = excluded.variable_count, buttons = excluded.buttons, header = excluded.header,
        supported = excluded.supported or (excluded.header is not null and templates.file is not null and templates.header = excluded.header), file = case when templates.header is not distinct from excluded.header then templates.file end, file_name = case when templates.header is not distinct from excluded.header then templates.file_name end`;
  }
  // Templates deleted at Meta, or left over from the simulator, can no longer be sent.
  const seen = list.map((t) => `${t.name}/${t.language}`);
  await sql`update templates set status = 'DELETED' where workspace_id = ${ws.id} and not (name || '/' || language = any(${seen}))`;
  await sql`update workspaces set templates_at = now() where id = ${ws.id}`;
  for (const t of list) {
    const was = before.get(`${t.name}/${t.language}`);
    if (!was || was === t.status) continue;
    if (t.status === "APPROVED") await alertAdmins(sql, ws.id, `Meta approved the template ${t.name}`);
    else if (was === "APPROVED" || t.status === "REJECTED") await alertAdmins(sql, ws.id, `The template ${t.name} can't be sent: Meta says ${t.status.toLowerCase().replaceAll("_", " ")}`);
  }
  return list.length;
}
/** Meta answers within minutes or days. Checked every ten minutes while one is waiting, otherwise every hour. */
export async function watchTemplates(pull: (ws: Workspace) => Promise<unknown> = pullTemplates) {
  const due = await sql<Workspace[]>`select w.* from workspaces w where w.active and w.wa_mode = 'cloud' and w.wa_waba_id is not null and (w.templates_at is null or w.templates_at < now() - interval '1 hour'
    or (w.templates_at < now() - interval '9 minutes' and exists (select 1 from templates t where t.workspace_id = w.id and t.status in ('PENDING','IN_APPEAL'))))`;
  for (const ws of due) try { await pull(ws); } catch (e) {
    await sql`update workspaces set templates_at = now() where id = ${ws.id}`; // Not again straight away. Number checks already report a broken connection.
    console.error("[templates]", ws.slug, (e as Error).message);
  }
}

/** Everything that sends the file kept with a template by itself, named the way the team knows it. */
export async function usedBy(db: Db, wsId: string) {
  const rows = await db<{ id: string; what: string }[]>`
    select b.template_id as id, 'the broadcast "' || b.name || '"' as what from broadcasts b where b.workspace_id = ${wsId} and b.status in ('scheduled','running','paused') and b.file is null
    union all select x.id, x.what from workspaces w, lateral (values (w.visit_template_id, 'visit reminders'), (w.order_template_id, 'order checks'), (w.pay_template_id, 'payment reminders')) x(id, what) where w.id = ${wsId} and x.id is not null
    union all select distinct (a->>'template_id')::uuid, 'the rule "' || r.name || '"' from automations r, jsonb_array_elements(r.actions) a where r.workspace_id = ${wsId} and r.enabled and a->>'type' = 'send_template'
    union all select template_id, count(*) || case when count(*) = 1 then ' scheduled message' else ' scheduled messages' end from later_messages where workspace_id = ${wsId} and status = 'waiting' and template_id is not null and file is null group by template_id`;
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.id] ??= []).push(r.what);
  return out;
}
