import { z } from "zod";
import type { Result } from "./action";
import { getCtx, type Ctx } from "./auth";
import { readBody } from "./body";
import { UserError } from "./outbound";

/** What went wrong, in the one shape the phone app understands. */
export const fail = (error: string, status = 422) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });
const JSON_MAX = 256 * 1024;

/** Runs a handler and turns expected failures into words for the person. */
export async function answer(fn: () => Promise<object>): Promise<Response> {
  try {
    const r = await fn();
    return r instanceof Response ? r : Response.json(r, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof UserError) return fail(e.message);
    if (e instanceof z.ZodError) return fail(e.issues[0].message, 400);
    if (e && typeof e === "object" && "digest" in e) return fail("You can't do that here.", 403); // A page would have been redirected.
    console.error(e);
    return fail("Something went wrong. Try again.", 500);
  }
}
/** The body as an object. An empty one counts as {}. */
export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const raw = await readBody(req, JSON_MAX);
  if (!raw) throw new UserError("That is too long.");
  if (!raw.length) return {};
  try { const v = JSON.parse(raw.toString("utf8")); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch { /* Said below. */ }
  throw new UserError("The app sent something unreadable. Update it and try again.");
}
type Params = Record<string, string>;
/** Every signed-in address of the phone app. It has to send its token itself: a browser cookie isn't enough, so another website can't use one. */
export const appRoute = (fn: (ctx: Ctx, req: Request, params: Params) => Promise<object>) => async (req: Request, { params }: { params: Promise<any> }) => {
  if (!/^Bearer /.test(req.headers.get("authorization") ?? "")) return fail("Sign in again.", 401);
  const ctx = await getCtx();
  if (!ctx) return fail("Sign in again.", 401);
  return answer(async () => fn(ctx, req, await params));
};
/** Passes on what a button on the website would have said. */
export function said(r: Result): object {
  if (r?.error) return fail(r.error);
  return { ok: r?.ok ?? "", data: r?.data ?? null };
}
/** The website's buttons take forms, so the app's fields become one. */
export function toForm(o: Record<string, unknown>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) if (["string", "number", "boolean"].includes(typeof x)) f.append(k, x === true ? "1" : x === false ? "" : String(x));
  return f;
}
