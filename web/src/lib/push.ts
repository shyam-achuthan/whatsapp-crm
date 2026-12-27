import * as webpush from "web-push";
import { decrypt, encrypt } from "./crypto";
import { sql } from "./db";
import { sendApp } from "./fcm";

/** The keys that prove alerts come from this install. Created once, then kept, because devices are tied to them. */
let keys: Promise<{ publicKey: string; privateKey: string }> | undefined;
export const vapid = () => (keys ??= (async () => {
  await sql`insert into app_secrets (name, value_enc) values ('vapid', ${encrypt(JSON.stringify(webpush.generateVAPIDKeys()))}) on conflict do nothing`;
  const [r] = await sql`select value_enc from app_secrets where name = 'vapid'`;
  return JSON.parse(decrypt(r.value_enc));
})().catch((e) => { keys = undefined; throw e; }));

/** Browsers only ever hand out addresses at their own push service, so anything else is refused. */
const SERVICES = [/^fcm\.googleapis\.com$/, /^([\w-]+\.)*push\.services\.mozilla\.com$/, /^([\w-]+\.)*push\.apple\.com$/, /^([\w-]+\.)*notify\.windows\.com$/];
export function isPushService(raw: string) {
  try { const u = new URL(raw); return u.protocol === "https:" && !u.port && !u.username && SERVICES.some((s) => s.test(u.hostname)); } catch { return false; }
}

type Send = (d: webpush.PushSubscription, body: string, o: webpush.RequestOptions) => Promise<unknown>;
/** Alerts every phone and browser these people switched on. The words pass through Google, Apple or Mozilla encrypted, but do show on a locked screen. */
export async function pushAlert(p: { workspaceId: string; conversationId?: string; users: string[]; text: string; test?: boolean; agency?: boolean }, send: Send = webpush.sendNotification, app: typeof sendApp = sendApp) {
  const devices = await sql`select d.*, w.brand_name, w.push_details from push_devices d join workspaces w on w.id = ${p.workspaceId}
    where d.user_id = any(${p.users}::uuid[]) and (d.session_id is null or exists (select 1 from sessions s where s.id = d.session_id and s.expires_at > now())) and (exists (select 1 from memberships m where m.workspace_id = w.id and m.user_id = d.user_id) or ${!!p.test} or (${!!p.agency} and exists (select 1 from users u where u.id = d.user_id and u.is_agency_admin)))`;
  if (!devices.length) return 0;
  const k = devices.some((d) => d.kind === "web") ? await vapid() : undefined, url = process.env.APP_URL ?? "";
  let ok = 0;
  await Promise.all(devices.map(async (d) => {
    const words = d.push_details || p.test || p.agency ? p.text : p.conversationId ? "A customer needs you" : "Something needs your attention";
    const body = JSON.stringify({ title: d.brand_name, body: words, url: p.conversationId ? `/inbox?c=${p.conversationId}` : p.agency ? "/company" : "/dashboard", tag: p.conversationId ?? "general" });
    try {
      if (d.kind === "app") {
        if ((await app(d.endpoint, { title: d.brand_name, body: words, ws: p.workspaceId, chat: p.conversationId })) === "gone") { await sql`delete from push_devices where id = ${d.id}`; return; }
      } else await send({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, body, { vapidDetails: { subject: url.startsWith("https://") ? url : "mailto:alerts@example.com", ...k! }, TTL: 900, urgency: "high", timeout: 10_000, ...(p.conversationId && { topic: p.conversationId.replace(/-/g, "") }) });
      ok++;
      await sql`update push_devices set last_ok_at = now() where id = ${d.id}`;
    } catch (e) {
      // The person removed the app or blocked alerts, so this device is gone for good.
      if ([404, 410].includes((e as webpush.WebPushError).statusCode)) await sql`delete from push_devices where id = ${d.id}`;
      else console.error("[push]", (e as webpush.WebPushError).statusCode ?? "", (e as Error).message);
    }
  }));
  return ok;
}
