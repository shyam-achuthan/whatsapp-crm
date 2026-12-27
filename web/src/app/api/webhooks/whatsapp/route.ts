import { sql } from "@/lib/db";
import { decrypt, hmac, safeEqual } from "@/lib/crypto";
import { readBody, tooLarge } from "@/lib/body";
import { queueChange } from "@/lib/inbound";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const [ws] = await sql`select 1 from workspaces where wa_verify_token = ${q.get("hub.verify_token") ?? ""}`;
  if (q.get("hub.mode") !== "subscribe" || !ws) return new Response("Forbidden", { status: 403 });
  return new Response(q.get("hub.challenge") ?? "", { headers: { "content-type": "text/plain" } });
}

/**
 * One URL serves every brand. The phone number ID says which workspace a change belongs to, and that workspace's own
 * app secret must have signed the request, so one brand's Meta app can't inject messages into another's inbox.
 */
export async function POST(req: Request) {
  const raw = await readBody(req);
  if (!raw) return tooLarge();
  const sig = req.headers.get("x-hub-signature-256") ?? "";
  let body: any;
  try { body = JSON.parse(raw.toString("utf8")); } catch { return new Response("Bad request", { status: 400 }); }
  const changes = (body.entry ?? []).flatMap((e: any) => e.changes ?? []).filter((c: any) => c.field === "messages" && c.value?.metadata?.phone_number_id);
  if (!changes.length) return new Response("ok");
  const ids = [...new Set<string>(changes.map((c: any) => String(c.value.metadata.phone_number_id)))];
  const rows = await sql<{ id: string; number_id: string; phone_number_id: string; wa_app_secret_enc: string | null }[]>`
    select w.id, n.id as number_id, n.phone_number_id, w.wa_app_secret_enc from numbers n join workspaces w on w.id = n.workspace_id where n.phone_number_id in ${sql(ids)} and w.wa_mode = 'cloud' and w.active`;
  const verified = new Map(rows.filter((w) => w.wa_app_secret_enc && safeEqual(sig, `sha256=${hmac(decrypt(w.wa_app_secret_enc), raw)}`)).map((w) => [w.phone_number_id, w]));
  // Written at most once a minute, so a flood costs nothing.
  const good = [...new Set([...verified.values()].map((w) => w.id))], bad = [...new Set(rows.map((r) => r.id))].filter((x) => !good.includes(x));
  if (good.length) await sql`update workspaces set hook_ok_at = now(), hook_bad_n = 0 where id = any(${good}::uuid[]) and (hook_ok_at is null or hook_bad_n > 0 or hook_ok_at < now() - interval '1 minute')`;
  if (bad.length) await sql`update workspaces set hook_bad_at = now(), hook_bad_n = hook_bad_n + 1 where id = any(${bad}::uuid[]) and (hook_bad_at is null or hook_bad_at < now() - interval '1 minute')`;
  if (!verified.size) return new Response("Invalid signature", { status: 401 });
  await sql.begin(async (tx) => {
    for (const c of changes) {
      const to = verified.get(String(c.value.metadata.phone_number_id));
      if (to) await queueChange(tx, { workspaceId: to.id, numberId: to.number_id }, c.value);
    }
  });
  return new Response("ok");
}
