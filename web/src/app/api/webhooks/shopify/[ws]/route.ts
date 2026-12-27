import { createHmac } from "node:crypto";
import { readBody, tooLarge } from "@/lib/body";
import { decrypt, safeEqual } from "@/lib/crypto";
import { sql } from "@/lib/db";
import { shopOrder } from "@/lib/shopify";
import type { Workspace } from "@/lib/types";
/** Shopify signs each notice with the secret shown in its admin, so an unsigned or altered one is refused. */
export async function POST(req: Request, { params }: { params: Promise<{ ws: string }> }) {
  const { ws: id } = await params;
  const [ws] = /^[0-9a-f-]{36}$/.test(id) ? await sql<Workspace[]>`select * from workspaces where id = ${id} and active and shopify_secret_enc is not null` : [];
  if (!ws) return new Response("Invalid signature", { status: 401 });
  const raw = await readBody(req);
  if (!raw) return tooLarge();
  const good = safeEqual(req.headers.get("x-shopify-hmac-sha256") ?? "", createHmac("sha256", decrypt(ws.shopify_secret_enc!)).update(raw).digest("base64"));
  if (!good) return new Response("Invalid signature", { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw.toString("utf8")); } catch { return new Response("Bad request", { status: 400 }); }
  return new Response(await shopOrder(ws, req.headers.get("x-shopify-topic") ?? "", body));
}
