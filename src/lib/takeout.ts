import { gzipSync } from "node:zlib";
import { sql, type Db } from "./db";
import { loadFile, removeFolder, removeFile } from "./storage";
import { UserError } from "./outbound";
import { csvCell } from "./util";

/** Everything a brand owns, in files any spreadsheet opens. Keys, passwords and access tokens are left out by name, so a new table is never included by accident. */
const TABLES: [string, string][] = [
  ["contacts", "id,name,wa_id,username,email,company,notes,tags,opt_in,opt_in_at,opt_in_source,lead_source,timezone,created_at"],
  ["contact_ways", "id,contact_id,wa_id,created_at"],
  ["conversations", "id,contact_id,number_id,team_id,owner_id,assignee_id,status,created_at,last_message_at"],
  ["messages", "seq,id,conversation_id,created_at,direction,sender,author_id,kind,body,transcript,media_name,media_file,status,error"],
  ["deals", "id,contact_id,stage_id,title,value,owner_id,won_by,won_at,lost_at,lost_reason,follow_up_on,follow_up_note,balance_due_on,renew_on,ref,created_at"],
  ["deal_events", "id,deal_id,kind,detail,by_user,at"], ["deal_people", "deal_id,contact_id,role,created_at"], ["dues", "id,deal_id,amount,due_on"], ["payments", "id,deal_id,amount,received_on,note,ref,by_user,at"],
  ["bookings", "id,contact_id,conversation_id,kind,title,detail,ref,value,at,user_id,status,created_at"],
  ["waits", "id,conversation_id,team_id,owner_id,answered_by,sender,waiting_since,answered_at,work_secs,met,own_met,own_secs,promised_by"],
  ["stages", "id,name,position,kind"], ["teams", "id,name,first_reply_mins,next_reply_mins,cover_mins"], ["numbers", "id,label,display_phone,team_id,owner_id"],
  ["templates", "id,name,language,category,status,body,file,file_name"], ["faqs", "id,question,answer"], ["automations", "id,name,enabled,trigger,keywords,delay_hours,actions"],
  ["conversation_events", "id,conversation_id,kind,from_user,to_user,by_user,note,at"], ["chat_reasons", "id,conversation_id,contact_id,team_id,by_user,reason,at"], ["solved", "id,conversation_id,team_id,asked_at,yes,answered_at"], ["ad_spend", "source,month,amount"],
  ["quick_replies", "id,shortcut,body,file,file_name"], ["broadcasts", "id,name,template_id,status,file,file_name,created_at,completed_at"], ["later_messages", "id,conversation_id,author_id,body,template_id,variables,send_at,status,file,file_name"], ["month_results", "month,name,rank,points,wins,helped"],
];
const cell = (v: unknown) => csvCell(v instanceof Date ? v.toISOString() : Array.isArray(v) ? v.join(", ") : v && typeof v === "object" ? JSON.stringify(v) : v);
/** One file inside a tar archive: a 512-byte header, the bytes, then padding. */
export function tarEntry(name: string, data: Buffer) {
  const h = Buffer.alloc(512), put = (s: string, at: number) => h.write(s, at, "latin1");
  put(name, 0); put("0000644\0", 100); put("0000000\0", 108); put("0000000\0", 116); put(`${data.length.toString(8).padStart(11, "0")}\0`, 124); put(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, "0")}\0`, 136);
  put("        ", 148); put("0", 156); put("ustar\0", 257); put("00", 263);
  put(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, "0")}\0 `, 148);
  return Buffer.concat([h, data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
}
const ROWS = 5000;
/** Made piece by piece, so a brand with a million messages doesn't fill the memory. */
export async function* takeout(wsId: string): AsyncGenerator<Buffer> {
  const missing: string[] = [];
  yield gzipSync(tarEntry("people.csv", Buffer.from("\ufeffid,name,email,role\r\n" + (await sql`select u.id, u.name, u.email, coalesce(m.role, 'left') as role from users u left join memberships m on m.user_id = u.id and m.workspace_id = ${wsId} where m.user_id is not null or u.id in (select author_id from messages where workspace_id = ${wsId} union select owner_id from deals where workspace_id = ${wsId} union select won_by from deals where workspace_id = ${wsId} union select by_user from deal_events where workspace_id = ${wsId} union select by_user from conversation_events where workspace_id = ${wsId} union select to_user from conversation_events where workspace_id = ${wsId} union select answered_by from waits where workspace_id = ${wsId}) order by u.name`).map((r) => [r.id, r.name, r.email, r.role].map(cell).join(",")).join("\r\n"))));
  for (const [table, list] of TABLES) {
    const cols = list.split(",");
    let part = 0;
    for await (const rows of sql`select ${sql(cols)} from ${sql(table)} where workspace_id = ${wsId} order by ${sql(cols[0])}`.cursor(ROWS)) {
      yield gzipSync(tarEntry(`${table}${part ? `-${part + 1}` : ""}.csv`, Buffer.from("\ufeff" + [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n"))));
      part++;
    }
  }
  yield gzipSync(tarEntry("deal_helpers.csv", Buffer.from("\ufeffdeal_id,user_id\r\n" + (await sql`select h.deal_id, h.user_id from deal_helpers h join deals d on d.id = h.deal_id where d.workspace_id = ${wsId}`).map((r) => `${r.deal_id},${r.user_id}`).join("\r\n"))));
  for await (const [m] of sql`select media_file, max(media_name) as media_name from (select media_file, media_name, seq from messages where workspace_id = ${wsId} and media_file is not null ${[..."quick_replies templates broadcasts later_messages".split(" ")].map((t) => sql`union all select file, file_name, 0 from ${sql(t)} where workspace_id = ${wsId} and file is not null `)}) x group by media_file order by min(seq)`.cursor(1)) {
    const at = m.media_file as string, ext = /\.[A-Za-z0-9]{1,5}$/.exec(m.media_name ?? "")?.[0] ?? "";
    const data = await loadFile(at).catch(() => null);
    if (data) yield gzipSync(tarEntry(`files/${at.split("/").pop()}${ext}`, data)); else missing.push(at);
  }
  if (missing.length) yield gzipSync(tarEntry("missing-files.txt", Buffer.from(missing.join("\n"))));
  yield gzipSync(Buffer.alloc(1024));
}
/** Removes a brand for good. Only a suspended one, so nothing is still arriving. People who belong to no other brand go too. */
export async function closeClient(id: string, typed: string) {
  const w = await sql.begin(async (tx) => {
    const [w] = await tx`select id, brand_name, active, logo_file from workspaces where id = ${id} for update`;
    if (!w) throw new UserError("That brand no longer exists.");
    if (w.active) throw new UserError("Suspend this brand first.");
    if (typed.trim() !== w.brand_name.trim()) throw new UserError(`Type ${w.brand_name} exactly as shown.`);
    if ((await tx`select 1 from workspaces limit 2`).length < 2) throw new UserError("This is the only workspace here, so it can't be deleted.");
    const people = (await tx`select user_id from memberships where workspace_id = ${id}`).map((r) => r.user_id as string);
    await tx`delete from jobs where payload->>'workspaceId' = ${id} or payload->>'messageId' in (select id::text from messages where workspace_id = ${id}) or payload->>'conversationId' in (select id::text from conversations where workspace_id = ${id}) or payload->>'endpointId' in (select id::text from webhook_endpoints where workspace_id = ${id})`;
    await tx`delete from workspaces where id = ${id}`;
    await tx`delete from users u where u.id = any(${people}::uuid[]) and not u.is_agency_admin and not exists (select 1 from memberships m where m.user_id = u.id)`;
    return w;
  });
  await removeFolder(id);
  if (w.logo_file) await removeFile(w.logo_file);
  return w.brand_name as string;
}
export const size = async (db: Db, id: string) => (await db`select (select count(*)::int from contacts where workspace_id = ${id}) as contacts, (select count(*)::int from messages where workspace_id = ${id}) as messages, (select count(*)::int from memberships where workspace_id = ${id}) as people`)[0] as { contacts: number; messages: number; people: number };
