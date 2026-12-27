import { saveContact } from "@/app/actions/crm";
import { contactName } from "@/components/bits";
import { cloak, matchesNumber, mayTry, record, seesContact } from "@/lib/access";
import { appRoute, readJson, said, toForm } from "@/lib/app-api";
import { sql } from "@/lib/db";

/** Customers this person may see, newest first. ?q= searches, ?size= asks for more. */
export const GET = appRoute(async (ctx, req) => {
  const at = new URL(req.url).searchParams, q = (at.get("q") ?? "").trim().slice(0, 100), size = Math.min(500, Math.max(20, Math.floor(Number(at.get("size"))) || 50)), like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
  const tries = !q || (await mayTry(ctx, q));
  if (q) await record(ctx, "searched", { detail: q, within: 30 });
  const rows = await sql<{ id: string; name: string; username: string | null; wa_id: string | null; company: string | null; tags: string[] }[]>`select c.id, c.name, c.username, c.wa_id, c.company, c.tags from contacts c where c.workspace_id = ${ctx.ws.id} and ${seesContact(ctx)} ${q ? sql`and (name ilike ${like} or email ilike ${like} or company ilike ${like} or username ilike ${like} or ${matchesNumber(ctx, tries ? q : "")})` : sql``} order by created_at desc, id limit ${size + 1}`;
  return { contacts: cloak(ctx, rows.slice(0, size)).map((c) => ({ id: c.id, name: contactName(c as Parameters<typeof contactName>[0]), phone: c.wa_id, company: c.company, tags: c.tags })), more: rows.length > size, paused: !tries };
});
/** Adds a customer. */
export const POST = appRoute(async (_, req) => {
  const b = await readJson(req), s = (k: string) => (typeof b[k] === "string" ? b[k] : "");
  return said(await saveContact(null, toForm({ name: s("name"), phone: s("phone"), email: s("email"), company: s("company"), notes: s("notes"), tags: s("tags"), opt_in: s("opt_in") || "unknown" })));
});
