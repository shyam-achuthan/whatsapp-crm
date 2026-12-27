import { createSign } from "node:crypto";

/** Alerts for the phone app, sent through Firebase to Android and iPhone. Off until whoever runs the install adds their own Firebase key. */
interface Account { project_id: string; client_email: string; private_key: string }
const AUD = "https://oauth2.googleapis.com/token";

/** The key file from Firebase, as it is or in base64. Null when there is none, an error when it's unusable. */
export function fcmAccount(raw = process.env.FCM_SERVICE_ACCOUNT ?? ""): Account | null {
  if (!raw.trim()) return null;
  let a: Partial<Account>;
  try { a = JSON.parse(raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")); } catch { throw new Error("FCM_SERVICE_ACCOUNT isn't a Firebase key file."); }
  if (!/^[a-z0-9-]{4,40}$/.test(a.project_id ?? "") || !/\.gserviceaccount\.com$/.test(a.client_email ?? "") || !a.private_key?.includes("PRIVATE KEY")) throw new Error("FCM_SERVICE_ACCOUNT isn't a Firebase key file.");
  return a as Account;
}
let pass: { who: string; token: string; until: number } | undefined;
async function access(a: Account, call: typeof fetch) {
  if (pass?.who === a.client_email && pass.until > Date.now()) return pass.token;
  const iat = Math.floor(Date.now() / 1000), part = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const note = `${part({ alg: "RS256", typ: "JWT" })}.${part({ iss: a.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: AUD, iat, exp: iat + 3600 })}`;
  const r = await call(AUD, { method: "POST", signal: AbortSignal.timeout(10_000), body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${note}.${createSign("RSA-SHA256").update(note).sign(a.private_key, "base64url")}` }) });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!r.ok || !j.access_token) throw new Error(`Google refused the Firebase key (${r.status}).`);
  pass = { who: a.client_email, token: j.access_token, until: Date.now() + ((j.expires_in ?? 3600) - 300) * 1000 };
  return pass.token;
}
export interface Alert { title: string; body: string; ws: string; chat?: string }
/** Sends to one phone. "gone" means the app was removed, so its address can be forgotten. */
export async function sendApp(token: string, m: Alert, call: typeof fetch = fetch): Promise<"ok" | "gone"> {
  const a = fcmAccount();
  if (!a) throw new Error("FCM_SERVICE_ACCOUNT isn't set, so the app gets no alerts while it's closed.");
  // A newer alert about the same chat replaces the last one instead of piling up.
  const tag = m.chat ?? "general";
  const r = await call(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
    method: "POST", signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${await access(a, call)}`, "content-type": "application/json" },
    body: JSON.stringify({ message: {
      token, notification: { title: m.title, body: m.body }, data: { ws: m.ws, ...(m.chat && { chat: m.chat }) },
      android: { priority: "HIGH", ttl: "900s", collapse_key: tag, notification: { channel_id: "chats", tag, default_sound: true } },
      apns: { headers: { "apns-priority": "10", "apns-expiration": String(Math.floor(Date.now() / 1000) + 900), "apns-collapse-id": tag }, payload: { aps: { sound: "default", "thread-id": tag } } },
    } }),
  });
  if (r.ok) return "ok";
  const why = await r.text().catch(() => "");
  if (r.status === 404 || why.includes("UNREGISTERED")) return "gone";
  if (r.status === 401) pass = undefined;
  throw new Error(`Firebase answered ${r.status}: ${/"status":\s*"(\w+)"/.exec(why)?.[1] ?? "no reason"}`);
}
