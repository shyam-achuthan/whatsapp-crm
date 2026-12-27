import { record, type Viewer } from "./access";
import { sql, type Db } from "./db";
import { UserError } from "./outbound";
import { emit } from "./outgoing-webhooks";
import { loadFile } from "./storage";
import type { Contact } from "./types";

/** Everything held about one customer, for when they ask. */
export async function gather(db: Db, wsId: string, id: string) {
  const [c] = await db<Contact[]>`select * from contacts where id = ${id} and workspace_id = ${wsId}`;
  if (!c) throw new UserError("Contact not found.");
  const also = (await db`select wa_id from contact_ways where contact_id = ${id} and wa_id is not null order by created_at`).map((w) => w.wa_id as string);
  const mine = db`(select id from conversations where contact_id = ${id})`;
  const [messages, notes, deals, payments, bookings, reasons, solved, enquiries, named] = await Promise.all([
    db`select m.id, m.created_at as at, m.direction, m.sender, m.kind, m.body, m.transcript, m.status, m.media_file, m.media_mime, m.media_name from messages m where m.conversation_id in ${mine} and (m.direction <> 'note' or m.sender = 'api') order by m.created_at, m.seq`,
    db`select created_at as at, body from messages where conversation_id in ${mine} and direction = 'note' and sender <> 'api' order by created_at`,
    db`select d.title, d.value, s.name as stage, d.created_at, d.won_at, d.lost_at, d.lost_reason, d.follow_up_on::text, d.follow_up_note from deals d join stages s on s.id = d.stage_id where d.contact_id = ${id} order by d.created_at`,
    db`select d.title as deal, p.amount, p.received_on::text, p.note from payments p join deals d on d.id = p.deal_id where d.contact_id = ${id} order by p.received_on`,
    db`select title, kind, status, at, value, created_at from bookings where contact_id = ${id} order by created_at`,
    db`select reason, at from chat_reasons where contact_id = ${id} order by at`,
    db`select asked_at, yes, answered_at from solved where conversation_id in ${mine} order by asked_at`,
    db`select e.at, e.kind, e.note from conversation_events e where e.conversation_id in ${mine} order by e.at`,
    db`select d.title as deal, p.role from deal_people p join deals d on d.id = p.deal_id where p.contact_id = ${id} order by d.created_at`,
  ]);
  return {
    details: { name: c.name, phone: c.wa_id, other_numbers: also, username: c.username, email: c.email, company: c.company, tags: c.tags, notes: c.notes, source: c.source, came_from: c.lead_source, first_seen: c.created_at },
    marketing_consent: { choice: c.opt_in, since: c.opt_in_at, recorded_as: c.opt_in_source },
    messages, private_team_notes: notes, deals, payments, bookings, chat_reasons: reasons, was_it_solved: solved, chat_history: enquiries, also_named_on: named,
  };
}

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "application/pdf": "pdf" };
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (b: Buffer) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** A plain zip without compression, written one file at a time so large chats don't fill the memory. */
export async function* zip(files: AsyncIterable<{ name: string; data: Buffer }>): AsyncGenerator<Buffer> {
  const index: Buffer[] = [];
  let offset = 0;
  for await (const { name, data } of files) {
    const n = Buffer.from(name, "utf8"), head = Buffer.alloc(30), dir = Buffer.alloc(46), crc = crc32(data);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(0x21, 12); head.writeUInt32LE(crc, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(n.length, 26);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(0x0800, 8); dir.writeUInt16LE(0x21, 14); dir.writeUInt32LE(crc, 16); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(data.length, 24); dir.writeUInt16LE(n.length, 28); dir.writeUInt32LE(offset, 42);
    index.push(dir, n);
    yield head; yield n; yield data;
    offset += head.length + n.length + data.length;
  }
  const all = Buffer.concat(index), end = Buffer.alloc(22), count = index.length / 2;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(all.length, 12); end.writeUInt32LE(offset, 16);
  yield all; yield end;
}
export async function* personFiles(g: Awaited<ReturnType<typeof gather>>, tz: string) {
  const when = (d: Date) => new Date(d).toLocaleString("en-GB", { timeZone: tz, dateStyle: "medium", timeStyle: "short" });
  const file = new Map<string, string>();
  g.messages.forEach((m, i) => { if (m.media_file) file.set(m.id, `files/${String(i + 1).padStart(4, "0")}.${EXT[String(m.media_mime).split(";")[0]] ?? "bin"}`); });
  const messages = g.messages.map(({ id, media_file: _, ...m }) => ({ ...m, file: file.get(id) }));
  yield { name: "customer.json", data: Buffer.from(JSON.stringify({ ...g, messages }, null, 2)) };
  yield { name: "chat.txt", data: Buffer.from("\ufeff" + g.messages.map((m) => `${when(m.at)}  ${m.direction !== "out" ? g.details.name || "Customer" : "Business"}: ${m.body || (m.transcript ? `[voice note] ${m.transcript}` : `[${m.kind}]`)}${file.has(m.id) ? `  (${file.get(m.id)})` : ""}`).join("\r\n")) };
  for (const m of g.messages) if (file.has(m.id)) {
    const data = await loadFile(m.media_file).catch(() => null);
    if (data) yield { name: file.get(m.id)!, data };
  }
}

/** Removes one customer. Only a fingerprint of their number stays, and only if they sent STOP, so an old list can't bring them back. */
export async function erase(c: Viewer, id: string) {
  return sql.begin(async (tx) => {
    const [p] = await tx<Contact[]>`select * from contacts where id = ${id} and workspace_id = ${c.ws.id} for update`;
    if (!p) throw new UserError("Contact not found.");
    const chats = (await tx`select id from conversations where contact_id = ${id}`).map((r) => r.id as string);
    const [{ n }] = await tx`select count(*)::int as n from messages where conversation_id = any(${chats}::uuid[]) and media_file is not null`;
    // Failed jobs are kept for a month, webhooks wait up to a day, and both can hold whole messages.
    const also = (await tx`select wa_id from contact_ways where contact_id = ${id} and wa_id is not null`).map((w) => w.wa_id as string);
    if (p.opt_in === "opted_out") for (const n of also) await tx`insert into stops (workspace_id, phone_hash) values (${c.ws.id}, encode(sha256(convert_to(${n}, 'UTF8')), 'hex')) on conflict do nothing`;
    const marks = [id, ...chats, ...(p.wa_id ? [p.wa_id] : []), ...also];
    // Jobs of every brand share one table, and two brands can have the same customer.
    await tx`delete from jobs where (payload->>'workspaceId' = ${c.ws.id} or payload->>'endpointId' in (select id::text from webhook_endpoints where workspace_id = ${c.ws.id}) or (kind = 'webhook_out' and payload->>'endpointId' not in (select id::text from webhook_endpoints))) and (status = 'failed' or (kind = 'webhook_out' and status = 'pending')) and exists (select 1 from unnest(${marks}::text[]) k where position(k in payload::text) > 0)`;
    // Searches typed by the team can hold their name or number.
    const typed = [p.name.trim().toLowerCase(), p.wa_id ?? "", p.wa_id?.slice(-10) ?? "", ...also, ...also.map((n) => n.slice(-10))].filter((x) => x.length >= 3);
    await tx`update access_log set detail = '' where workspace_id = ${c.ws.id} and kind = 'searched' and (lower(trim(detail)) = any(${typed}) or (length(regexp_replace(detail, '\\D', '', 'g')) >= 6 and position(regexp_replace(detail, '\\D', '', 'g') in ${p.wa_id ?? ""}) > 0))`;
    // Their sales and payments go too, so the record says what each ended month lost.
    const lost = await tx`select to_char(m, 'Mon YYYY') as month, sum(won)::text as won, sum(paid)::text as paid from (
      select date_trunc('month', d.won_at at time zone w.timezone) as m, d.value as won, 0 as paid from deals d join workspaces w on w.id = d.workspace_id where d.contact_id = ${id} and d.won_at is not null
      union all select date_trunc('month', p.received_on::timestamp), 0, p.amount from payments p join deals d on d.id = p.deal_id where d.contact_id = ${id}) x group by m order by m`;
    await emit(tx, c.ws.id, "contact.deleted", { contact_id: id });
    await tx`delete from contacts where id = ${id}`;
    await record(c, "deleted", { detail: `${p.wa_id ? `Number ending ${p.wa_id.slice(-4)}` : "Number hidden"}${lost.map((l) => `. ${l.month}: ${Number(l.won)} won, ${Number(l.paid)} received`).join("")}` }, tx);
    return { files: n as number };
  });
}
