"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { record } from "@/lib/access";
import { act, guard, str, uuid, type Result } from "@/lib/action";
import { cameFrom, currentDesk, endSession, knownHere, setDesk, startSession } from "@/lib/auth";
import { sha256, token } from "@/lib/crypto";
import { sql } from "@/lib/db";
import { authenticate } from "@/lib/reset";
import { checkPin, savePin } from "@/lib/desks";
import { UserError } from "@/lib/outbound";

export async function makeDesk(_: Result, f: FormData) {
  return act("admin", async (c) => {
    const v = z.object({ name: z.string().min(1, "Name this screen.").max(60), mins: z.coerce.number().int().min(1).max(60) }).parse({ name: str(f, "name"), mins: str(f, "mins") }), t = token();
    await sql`insert into desks (workspace_id, name, token_hash, lock_mins, created_by) values (${c.ws.id}, ${v.name}, ${sha256(t)}, ${v.mins}, ${c.user.id})`;
    await record(c, "access", { detail: `Shared screen added: ${v.name}` });
    await endSession(); // The admin's own month-long session must not stay behind on a shared screen.
    await setDesk(t);
    redirect("/desk");
  });
}
export async function dropDesk(id: string) {
  return act("admin", async (c) => {
    const [d] = await sql`delete from desks where id = ${uuid(id)} and workspace_id = ${c.ws.id} returning name`;
    if (d) await record(c, "access", { detail: `Shared screen removed: ${d.name}` });
    return { ok: "Removed. Anyone signed in there is signed out." };
  });
}
export async function setPin(_: Result, f: FormData) {
  return act("agent", async (c) => {
    // Someone who finds the screen unlocked must not be able to choose a new PIN.
    await authenticate(c.user.email, String(f.get("password") ?? ""), await cameFrom(), await knownHere(c.user.email));
    await savePin(c.ws.id, c.user.id, str(f, "pin"));
    return { ok: "PIN saved" };
  });
}
export async function pinSignIn(_: Result, f: FormData) {
  return guard(async () => {
    const desk = await currentDesk();
    if (!desk) redirect("/login");
    const id = uuid(str(f, "user"));
    await checkPin(desk, id, str(f, "pin"));
    await endSession();
    await startSession(id, desk.workspace_id, true);
    await sql`insert into access_log (workspace_id, user_id, user_name, kind, detail) select ${desk.workspace_id}, id, name, 'signed_in', ${`Shared screen: ${desk.name}`} from users where id = ${id}`;
    redirect("/dashboard");
  });
}
