import { randomUUID } from "node:crypto";
import { lookup as resolve } from "node:dns";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Agent, fetch as rawFetch } from "undici";
import { sql, type Db } from "./db";
import { decrypt, hmac } from "./crypto";
import { enqueue } from "./queue";

export type EventName = "message.received" | "message.status" | "contact.created" | "contact.deleted" | "contact.merged" | "contact.consent" | "conversation.handoff" | "conversation.assigned" | "conversation.overdue" | "number.down" | "deal.moved" | "booking.updated";

export async function emit(db: Db, workspaceId: string, event: EventName, data: object) {
  const eps = await db<{ id: string }[]>`select id from webhook_endpoints where workspace_id = ${workspaceId}`;
  // The same id on every retry, so a receiver can tell a repeat from something new.
  const id = randomUUID();
  for (const e of eps) await enqueue(db, "webhook_out", { endpointId: e.id, body: JSON.stringify({ id, event, workspace_id: workspaceId, at: new Date().toISOString(), data }) });
}
/** Someone agreed to marketing or stopped it. Other systems that write to them need to know too. */
export async function emitConsent(db: Db, workspaceId: string, contactId: string) {
  const [c] = await db`select id, wa_id, opt_in, opt_in_source, opt_in_at from contacts where id = ${contactId} and workspace_id = ${workspaceId}`;
  if (c) await emit(db, workspaceId, "contact.consent", { contact_id: c.id, phone: c.wa_id, opt_in: c.opt_in, source: c.opt_in_source, at: c.opt_in_at });
}
/** Tells other systems what became of a message they sent. Not for broadcasts or the team's own messages, which would be thousands. */
export async function emitStatus(db: Db, messageId: string) {
  const [m] = await db`select m.id, m.workspace_id, m.conversation_id, m.status, m.error, v.contact_id from messages m join conversations v on v.id = m.conversation_id where m.id = ${messageId} and m.sender = 'api' and m.direction = 'out'`;
  if (m) await emit(db, m.workspace_id, "message.status", { message_id: m.id, conversation_id: m.conversation_id, contact_id: m.contact_id, status: m.status, error: m.error });
}

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["168.63.129.16", 32], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 96], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["2001::", 32], ["2002::", 16], ["fec0::", 10], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) blocked.addSubnet(net, bits, "ipv6");
export const isPrivate = (ip: string) => blocked.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");

const base = { maxResponseSize: 4 * 1024 * 1024, connections: 4 };
export const inside = new Agent(base);
/** Checks the address at the moment of connecting, so a name can't pass the check and then point inside. */
export const outside = new Agent({ ...base, connect: { lookup: (host, opts, cb) => resolve(host, { ...opts, all: true }, (e, all) => {
  if (e) return cb(e, "", 4);
  if (all.some((a) => isPrivate(a.address))) return cb(new Error("That address is on a private network."), "", 4);
  return opts.all ? (cb as any)(null, all) : cb(null, all[0].address, all[0].family);
}) } });

/** Hosts on the private network that whoever runs this installation has allowed by name, one list for tools and one for webhooks. */
export const allowed = (list: "PRIVATE_TOOL_HOSTS" | "PRIVATE_WEBHOOK_HOSTS", host: string) => (process.env[list] ?? "").split(",").map((h) => h.trim()).filter(Boolean).includes(host.replace(/^\[|\]$/g, ""));
/** Brand admins choose these URLs, so refuse ones that point inside the host's own network. */
export async function assertPublicUrl(raw: string) {
  const u = new URL(raw);
  if (!["https:", "http:"].includes(u.protocol)) throw new Error("Webhook URLs must use http or https.");
  if (allowed("PRIVATE_WEBHOOK_HOSTS", u.hostname)) return;
  const addrs = await lookup(u.hostname.replace(/^\[|\]$/g, ""), { all: true });
  if (addrs.some((a) => isPrivate(a.address))) throw new Error("Webhook URL points to a private address.");
}

export async function deliverWebhook(p: { endpointId: string; body: string }) {
  const [e] = await sql`select * from webhook_endpoints where id = ${p.endpointId}`;
  if (!e) return;
  let status: string;
  try {
    await assertPublicUrl(e.url);
    const r = await rawFetch(e.url, {
      dispatcher: allowed("PRIVATE_WEBHOOK_HOSTS", new URL(e.url).hostname) ? inside : outside, method: "POST", body: p.body, redirect: "manual", signal: AbortSignal.timeout(10_000),
      headers: { "content-type": "application/json", "x-crm-signature": `sha256=${hmac(decrypt(e.secret_enc), p.body)}` },
    });
    void r.body?.cancel().catch(() => {});
    status = `HTTP ${r.status}`;
    if (!r.ok) throw new Error(status);
  } catch (err) {
    status = String((err as any).cause?.message ?? (err as Error).message).slice(0, 200);
    await sql`update webhook_endpoints set last_status = ${status}, last_at = now() where id = ${e.id}`;
    throw err;
  }
  await sql`update webhook_endpoints set last_status = ${status}, last_at = now() where id = ${e.id}`;
}
