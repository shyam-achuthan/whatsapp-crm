"use server";
import { openChat } from "@/lib/access";
import { act, str, uuid, type Result } from "@/lib/action";
import { sql } from "@/lib/db";
import { alertUsers, notify } from "@/lib/events";
import { UserError } from "@/lib/outbound";
import { mayReview } from "@/lib/review";

export async function addCoaching(_: Result, f: FormData) {
  return act("agent", async (c) => {
    const who = uuid(str(f, "user")), body = str(f, "body").slice(0, 2000), chat = str(f, "chat");
    if (who === c.user.id || !(await mayReview(c, who))) throw new UserError("Only their lead or an admin can do this.");
    if (!body) throw new UserError("Write the note.");
    const v = chat ? await openChat(c, uuid(chat)) : null;
    await sql`insert into coaching_notes (workspace_id, user_id, author_id, conversation_id, body) values (${c.ws.id}, ${who}, ${c.user.id}, ${v?.id ?? null}, ${body})`;
    await alertUsers(sql, c.ws.id, undefined, [who], `${c.user.name} left you a note`);
    await notify(sql, c.ws.id);
    return { ok: "Note sent" };
  });
}
export async function seenCoaching(id: string) {
  return act("agent", async (c) => { await sql`update coaching_notes set seen_at = coalesce(seen_at, now()) where id = ${uuid(id)} and workspace_id = ${c.ws.id} and user_id = ${c.user.id}`; return { ok: "" }; });
}
/** Only the person who wrote it can take it back. */
export async function dropCoaching(id: string) {
  return act("agent", async (c) => { await sql`delete from coaching_notes where id = ${uuid(id)} and workspace_id = ${c.ws.id} and author_id = ${c.user.id}`; return { ok: "Note deleted" }; });
}
