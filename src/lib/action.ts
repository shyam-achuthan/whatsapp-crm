import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireCtx, type Ctx } from "./auth";
import { sha256 } from "./crypto";
import type { Db } from "./db";
import { UserError } from "./outbound";
import type { Role } from "./types";
import { MetaError } from "./whatsapp";

export type Result = { ok?: string; error?: string; data?: any } | null;

/** Turns expected failures into messages for the form. Anything else is logged and hidden. */
export async function guard(fn: () => Promise<Result | void>): Promise<Result> {
  try {
    const r = await fn();
    revalidatePath("/", "layout");
    return r ?? { ok: "Saved" };
  } catch (e) {
    if (e instanceof UserError || e instanceof MetaError) return { error: e.message };
    if (e instanceof z.ZodError) return { error: e.issues[0].message };
    if (e && typeof e === "object" && "digest" in e) throw e; // Next.js redirect
    if ((e as any)?.code === "23505") return { error: "That already exists. Use a different value." };
    console.error(e);
    return { error: "Something went wrong. Try again." };
  }
}
export async function act(min: Role, fn: (ctx: Ctx) => Promise<Result | void>): Promise<Result> {
  const ctx = await requireCtx(min);
  return guard(() => fn(ctx));
}
/** False when this exact form already went through, but the answer never reached the person's phone. Must share the transaction that saves the work. */
export async function firstTime(tx: Db, userId: string, what: string, f: FormData) {
  const key = String(f.get("_once") ?? "").slice(0, 80);
  if (!key) return true;
  const id = `${what}:${userId}:${key}`, said = sha256(JSON.stringify([...f.entries()].filter(([k]) => k !== "_once" && !k.startsWith("$ACTION")).map(([k, v]) => [k, String(v)])));
  if ((await tx`insert into once (key, response) values (${id}, ${tx.json(said)}) on conflict do nothing returning 1`).length) return true;
  const [was] = await tx`select response from once where key = ${id}`;
  if (was?.response !== said) throw new UserError("Your first try did go through, so this change wasn't saved. Close this window and check what's there.");
  return false;
}
export const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
export const uuid = (v: unknown) => z.uuid("That item no longer exists.").parse(v);
