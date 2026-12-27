import { decrypt } from "./crypto";
import type { Workspace } from "./types";

const BASE = () => `${process.env.GRAPH_API_URL ?? "https://graph.facebook.com"}/${process.env.GRAPH_API_VERSION ?? "v27.0"}`;

export class MetaError extends Error {
  /** retryable is true only when Meta definitely did not accept the request. */
  constructor(message: string, public retryable: boolean, public code?: number) { super(message); }
}
// App, WABA and pair rate limits.
const RATE_CODES = new Set([4, 80007, 130429, 131048, 131056]);

// Token expired, account blocked or locked, number not registered: the number can't send until someone fixes it.
export const DOWN_CODES = new Set([190, 368, 131031, 131045, 133010]);

/** Not Meta's codes. OFFLINE: never sent. UNSURE: sent, but the answer was lost. */
export const OFFLINE = -1, UNSURE = -2;
const NEVER_SENT = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
/** The customer pressed "stop" on marketing messages inside WhatsApp itself. */
export const STOPPED = 131050;

function creds(ws: Workspace) {
  if (!ws.wa_token_enc) throw new MetaError("WhatsApp is not connected. Add credentials in Settings.", false);
  return { token: decrypt(ws.wa_token_enc) };
}
const linked = (phoneId: string | null) => { if (!phoneId) throw new MetaError("This number isn't linked to Meta. Check Settings, WhatsApp.", false); return phoneId; };
async function call(token: string, path: string, init: RequestInit = {}): Promise<any> {
  let res: Response;
  try {
    res = await fetch(`${BASE()}/${path}`, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    const why = String((e as any)?.cause?.code ?? "");
    // No connection was ever made, so nothing can have arrived and trying again is safe.
    if (NEVER_SENT.has(why)) throw new MetaError(`Could not reach Meta (${why})`, true, OFFLINE);
    // The request may have reached Meta, so retrying could message the customer twice.
    throw new MetaError(`Meta didn't confirm in time: ${(e as Error).message}`, false, UNSURE);
  }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const err = data.error ?? {};
    // A gateway gave up, not WhatsApp. The message may still have been passed on.
    if (res.status >= 500 && err.code === undefined) throw new MetaError(`Meta didn't confirm in time: HTTP ${res.status}`, false, UNSURE);
    throw new MetaError(err.error_data?.details || err.message || `Meta returned HTTP ${res.status}`, res.status === 429 || RATE_CODES.has(err.code), err.code);
  }
  return data;
}
const post = (token: string, path: string, body: object) =>
  call(token, path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** The known number, otherwise the business-scoped user ID Meta sends for people who hide theirs. */
export const recipient = (c: Known) => (knownPhone(c) ? { to: knownPhone(c)! } : { recipient: c.wa_user_id! });

type Known = { wa_id: string | null; wa_user_id: string | null; wa_proven: boolean };
/** The customer's number, if it's certainly theirs. One that was typed in for somebody who hides theirs could be a stranger's, so it's never used to send or to look things up. */
export function knownPhone(c: Known) { return c.wa_id && (c.wa_proven || !c.wa_user_id) ? c.wa_id : null; }
export async function send(ws: Workspace, phoneId: string | null, to: ReturnType<typeof recipient>, content: { type: string; [k: string]: unknown }, ref?: string): Promise<string> {
  const { token } = creds(ws);
  const r = await post(token, `${linked(phoneId)}/messages`, { messaging_product: "whatsapp", recipient_type: "individual", ...to, ...content, ...(ref && { biz_opaque_callback_data: ref }) }); // Meta repeats ref in every delivery report.
  return r.messages[0].id;
}
export async function uploadMedia(ws: Workspace, phoneId: string | null, data: Uint8Array, mime: string, name: string): Promise<string> {
  const { token } = creds(ws);
  const to = linked(phoneId);
  const f = new FormData();
  f.set("messaging_product", "whatsapp");
  f.set("type", mime);
  f.set("file", new Blob([new Uint8Array(data)], { type: mime }), name);
  try {
    return (await call(token, `${to}/media`, { method: "POST", body: f })).id;
  } catch (e) {
    // An upload is invisible to the customer, so it is always safe to repeat unless Meta rejected the file.
    if (e instanceof MetaError && (e.code === undefined || e.code === UNSURE)) throw new MetaError(e.message, true);
    throw e;
  }
}
export async function downloadMedia(ws: Workspace, id: string): Promise<{ data: Buffer; mime: string }> {
  const { token } = creds(ws);
  const meta = await call(token, encodeURIComponent(id));
  const res = await fetch(meta.url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Media download failed with HTTP ${res.status}`);
  return { data: Buffer.from(await res.arrayBuffer()), mime: meta.mime_type };
}
export interface MetaNumber { id: string; display_phone_number: string; verified_name: string; quality_rating?: string; status?: string }
const NUMBER_FIELDS = "id,display_phone_number,verified_name,quality_rating,status";
/** Every number in the business account. Also proves the token works. */
export async function listNumbers(ws: Workspace): Promise<MetaNumber[]> {
  return (await call(creds(ws).token, `${ws.wa_waba_id}/phone_numbers?fields=${NUMBER_FIELDS}&limit=100`)).data;
}
export const getNumber = (ws: Workspace, phoneId: string): Promise<MetaNumber> => call(creds(ws).token, `${phoneId}?fields=${NUMBER_FIELDS}`);
export const registerNumber = (ws: Workspace, phoneId: string, pin: string) => post(creds(ws).token, `${phoneId}/register`, { messaging_product: "whatsapp", pin });
export async function subscribeApp(ws: Workspace) {
  return post(creds(ws).token, `${ws.wa_waba_id}/subscribed_apps`, {});
}
export interface MetaTemplate { name: string; language: string; status: string; category: string; components: any[] }
export async function listTemplates(ws: Workspace): Promise<MetaTemplate[]> {
  if (!ws.wa_waba_id) throw new MetaError("Add the WhatsApp Business Account ID in Settings first.", false);
  const { token } = creds(ws);
  const out: MetaTemplate[] = [];
  let after = "", pages = 0;
  do {
    const r = await call(token, `${ws.wa_waba_id}/message_templates?fields=name,language,status,category,components&limit=100${after && `&after=${encodeURIComponent(after)}`}`);
    out.push(...r.data);
    after = r.paging?.next ? r.paging.cursors.after : "";
  } while (after && ++pages < 100);
  return out;
}
export async function createTemplate(ws: Workspace, t: { name: string; language: string; category: string; body: string; examples: string[]; buttons?: string[] }) {
  if (!ws.wa_waba_id) throw new MetaError("Add the WhatsApp Business Account ID in Settings first.", false);
  return post(creds(ws).token, `${ws.wa_waba_id}/message_templates`, {
    name: t.name, language: t.language, category: t.category,
    components: [{ type: "BODY", text: t.body, ...(t.examples.length && { example: { body_text: [t.examples] } }) }, ...(t.buttons?.length ? [{ type: "BUTTONS", buttons: t.buttons.map((text) => ({ type: "QUICK_REPLY", text })) }] : [])],
  });
}
