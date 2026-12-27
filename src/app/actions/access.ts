"use server";
import { olderThan } from "@/lib/keep";
import { z } from "zod";
import { madeBy, record, removePerson } from "@/lib/access";
import { act, str, uuid, type Result } from "@/lib/action";
import { sql } from "@/lib/db";
import { notify } from "@/lib/events";
import { UserError } from "@/lib/outbound";

export async function saveAccess(_: Result, f: FormData) {
  return act("admin", async (c) => {
    const visibility = z.enum(["all", "group", "own"]).parse(str(f, "visibility")), mask = f.get("mask_numbers") === "on";
    const codes = f.get("admin_codes") === "on";
    if (codes && !c.ws.admin_codes && !c.user.codes) throw new UserError("Turn on sign-in codes for your own account first.");
    await sql`update workspaces set admin_codes = ${codes}, visibility = ${visibility}, mask_numbers = ${mask}, push_details = ${f.get("push_details") === "on"} where id = ${c.ws.id}`;
    await record(c, "access", { detail: `Agents see ${{ all: "every customer", group: "their groups", own: "their own customers" }[visibility]}. Phone numbers ${mask ? "hidden" : "shown"}. Admin sign-in codes ${codes ? "required" : "optional"}` });
    await notify(sql, c.ws.id);
    return { ok: "Saved. This applies to everyone straight away." };
  });
}
export async function removeMember(_: Result, f: FormData) {
  return act("admin", async (c) => {
    const id = uuid(str(f, "user")), to = str(f, "to") ? uuid(str(f, "to")) : null;
    if (id === c.user.id) throw new UserError("You can't remove yourself. Ask another admin.");
    const n = await sql.begin(async (tx) => {
      const rows = await tx`select m.user_id, m.role, u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${c.ws.id} for update of m`;
      const m = rows.find((r) => r.user_id === id);
      if (!m) throw new UserError("That person isn't in this workspace.");
      if (m.role === "owner" && c.role !== "owner") throw new UserError("Only an owner can change owners.");
      if (m.role === "owner" && rows.filter((r) => r.role === "owner").length === 1) throw new UserError("Keep at least one owner.");
      const links = await madeBy(tx, c.ws.id, id), choice = str(f, "links");
      if (links && !["keep", "delete"].includes(choice)) throw new UserError("Choose what happens to the API keys and webhooks they made.");
      if (links && choice === "delete") { await tx`delete from api_keys where workspace_id = ${c.ws.id} and made_by = ${id}`; await tx`delete from webhook_endpoints where workspace_id = ${c.ws.id} and made_by = ${id}`; }
      const moved = await removePerson(tx, c.ws.id, id, to);
      await record(c, "removed_person", { detail: `${m.name}, ${moved} chats passed to ${to ? rows.find((r) => r.user_id === to)?.name : "the group"}${links ? `, their ${links} API keys and webhooks ${choice === "delete" ? "deleted" : "kept"}` : ""}` }, tx);
      await notify(tx, c.ws.id);
      return moved;
    });
    return { ok: `Removed. ${n} ${n === 1 ? "chat was" : "chats were"} passed on.` };
  });
}
/** How long chats are kept. Shortening it deletes for good, so it says how much and asks for the word. */
export async function saveKeep(_: Result, f: FormData) {
  return act("admin", async (c) => {
    const months = z.enum(["", "3", "6", "12", "24", "36"]).parse(str(f, "months")), n = months ? Number(months) : null;
    if (n === c.ws.keep_months) return { ok: "Nothing changed" };
    if (n && str(f, "confirm") !== "DELETE") { const old = await olderThan(sql, c.ws.id, n); throw new UserError(`This deletes the words and files of ${old.toLocaleString("en")} ${old === 1 ? "message" : "messages"} now, and of others as they get older. It can't be undone. Type DELETE to confirm.`); }
    await sql`update workspaces set keep_months = ${n} where id = ${c.ws.id}`;
    await record(c, "access", { detail: n ? `Chats are deleted after ${n} months` : "Chats are kept for good" });
    await notify(sql, c.ws.id);
    return { ok: n ? `Chats older than ${n} months are being deleted` : "Chats are kept until someone deletes them" };
  });
}
