"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { guard, str, uuid, type Result } from "@/lib/action";
import { askCode, cameFrom, dropHalf, endSession, halfway, getUser, knownHere, sessionHash, startSession, switchWorkspace, workspacesFor } from "@/lib/auth";
import { hashPassword, sha256 } from "@/lib/crypto";
import { sql } from "@/lib/db";
import { beginCodes, checkCode, clearCodes, confirmCodes, renewSpare } from "@/lib/codes";
import QRCode from "qrcode";
import { UserError } from "@/lib/outbound";
import { authenticate, readReset, useReset as redeem } from "@/lib/reset";

export async function login(_: Result, f: FormData) {
  return guard(async () => {
    const email = str(f, "email").toLowerCase(), id = await authenticate(email, String(f.get("password") ?? ""), await cameFrom(), await knownHere(email));
    const ws = str(f, "workspace");
    await sql`update memberships set pin_fails = 0 where user_id = ${id}`; // A password proves who it is, so a locked PIN opens again.
    await enter(id, /^[0-9a-f-]{36}$/.test(ws) ? ws : null, "/dashboard");
  });
}
const note = (userId: string, kind: string, detail = "") => sql`insert into access_log (workspace_id, user_id, user_name, kind, detail) select m.workspace_id, u.id, u.name, ${kind}, ${detail} from memberships m join users u on u.id = m.user_id where m.user_id = ${userId}`;
/** Every way in with a password ends here, so none of them can skip the code. */
async function enter(id: string, ws: string | null, to: string) {
  const [u] = await sql`select totp_at from users where id = ${id}`;
  if (u.totp_at) await askCode(id, ws, to);
  await startSession(id, ws);
  await note(id, "signed_in");
  redirect(to);
}
export async function loginCode(_: Result, f: FormData) {
  return guard(async () => {
    const h = await halfway();
    if (!h) redirect("/login");
    const left = await checkCode(h.id, str(f, "code"));
    await dropHalf();
    await startSession(h.id, h.ws);
    await note(h.id, "signed_in", left === null ? "" : `With a spare code, ${left} left`);
    redirect(left !== null && left < 3 ? "/account" : h.to);
  });
}
/** Changing how someone signs in needs their password again, so an unlocked computer isn't enough. */
async function self(f: FormData) {
  const u = await getUser();
  if (!u) redirect("/login");
  if (u.pin) throw new UserError("Sign in with your password on your own device to do this.");
  await authenticate(u.email, String(f.get("password") ?? ""), await cameFrom(), await knownHere(u.email));
  return u;
}
export async function startCodes(_: Result, f: FormData) {
  return guard(async () => {
    const { secret, email } = await beginCodes((await self(f)).id);
    const [w] = await sql`select brand_name from workspaces w join sessions s on s.workspace_id = w.id where s.token_hash = ${await sessionHash()}`;
    const issuer = encodeURIComponent((w?.brand_name ?? "CRM").replace(/:/g, " ")), url = `otpauth://totp/${issuer}:${encodeURIComponent(email)}?secret=${secret}&issuer=${issuer}`;
    return { ok: "", data: { secret, url, qr: await QRCode.toDataURL(url, { margin: 1, width: 360 }) } };
  });
}
export async function finishCodes(_: Result, f: FormData) {
  return guard(async () => {
    const u = await getUser();
    if (!u) redirect("/login");
    if (u.codes || u.pin) throw new UserError("Sign-in codes are already on.");
    const data = await confirmCodes(u.id, str(f, "code"));
    await sql`delete from sessions where user_id = ${u.id} and token_hash <> ${await sessionHash()}`;
    await note(u.id, "codes", "Turned on");
    return { ok: "Sign-in codes are on. Other devices were signed out.", data };
  });
}
export async function newSpareCodes(_: Result, f: FormData) {
  return guard(async () => ({ ok: "New spare codes made. The old ones no longer work.", data: await renewSpare((await self(f)).id) }));
}
export async function stopCodes(_: Result, f: FormData) {
  return guard(async () => { const u = await self(f); await checkCode(u.id, str(f, "code")); await clearCodes(u.id); await note(u.id, "codes", "Turned off"); return { ok: "Sign-in codes are off" }; });
}
/** One sign-in, or every other one when no id is given. */
export async function endSessions(id?: string) {
  return guard(async () => {
    const u = await getUser();
    if (!u || u.pin) redirect("/login");
    const r = await sql`delete from sessions where user_id = ${u.id} and token_hash <> ${await sessionHash()} ${id ? sql`and id = ${uuid(id)}` : sql``}`;
    return { ok: r.count === 1 ? "Signed out there" : `Signed out on ${r.count} devices` };
  });
}
export async function logout() { await endSession(); redirect("/login"); }

const Password = z.string().min(10, "Use at least 10 characters for the password.").max(200);
export async function acceptInvite(_: Result, f: FormData) {
  return guard(async () => {
    const hash = sha256(str(f, "token"));
    const [inv] = await sql`select * from invites where token_hash = ${hash} and accepted_at is null and expires_at > now()`;
    if (!inv) throw new UserError("This invite has expired or was already used. Ask for a new link.");
    // Checked again, because whoever made the link may have left or lost their role since.
    if (inv.made_by && !(await sql`select 1 from users u left join memberships m on m.user_id = u.id and m.workspace_id = ${inv.workspace_id} where u.id = ${inv.made_by} and (u.is_agency_admin or m.role = 'owner' or (m.role = 'admin' and ${inv.role !== "owner"}))`).length) throw new UserError("Whoever sent this invite can't add people any more. Ask for a new link.");
    const [existing] = await sql`select id from users where email = ${inv.email}`;
    let userId = existing?.id as string | undefined;
    const pw = String(f.get("password") ?? "");
    const pwHash = userId ? null : await hashPassword(Password.parse(pw));
    const name = userId ? "" : z.string().min(1, "Enter your name.").max(100).parse(str(f, "name"));
    if (userId) await authenticate(inv.email, pw, await cameFrom(), await knownHere(inv.email));
    await sql.begin(async (tx) => {
      const [used] = await tx`update invites set accepted_at = now() where id = ${inv.id} and accepted_at is null returning id`;
      if (!used) throw new UserError("This invite was already used.");
      if (!userId) [{ id: userId }] = await tx`insert into users (email, name, password_hash) values (${inv.email}, ${name}, ${pwHash}) returning id` as unknown as { id: string }[];
      await tx`insert into memberships (workspace_id, user_id, role) values (${inv.workspace_id}, ${userId!}, ${inv.role}) on conflict do nothing`;
      // Any other link they were sent is used up too, so it can't bring back a role they lose later.
      await tx`delete from invites where workspace_id = ${inv.workspace_id} and lower(email) = ${inv.email.toLowerCase()} and accepted_at is null`;
      await tx`insert into team_members (team_id, workspace_id, user_id) select id, workspace_id, ${userId!} from teams where workspace_id = ${inv.workspace_id} and ${inv.team_id ? tx`id = ${inv.team_id}` : tx`is_default`} on conflict do nothing`;
    });
    await enter(userId!, inv.workspace_id, "/inbox");
  });
}
export async function choosePassword(_: Result, f: FormData) {
  return guard(async () => {
    const link = str(f, "token"), pw = Password.parse(String(f.get("password") ?? ""));
    // Looked up first, because hashing is slow on purpose and a made-up link must not cost anything.
    if (!(await readReset(link))) throw new UserError("This link has expired or was already used. Ask for a new one.");
    const r = await redeem(link, await hashPassword(pw));
    await enter(r.user_id, r.workspace_id, r.agency ? "/company" : "/dashboard");
  });
}
export async function changePassword(_: Result, f: FormData) {
  return guard(async () => {
    const u = await getUser();
    if (!u) redirect("/login");
    if (u.pin) throw new UserError("Sign in with your password on your own device to do this.");
    await authenticate(u.email, String(f.get("current") ?? ""), await cameFrom(), await knownHere(u.email));
    await sql`update users set password_hash = ${await hashPassword(Password.parse(String(f.get("next") ?? "")))} where id = ${u.id}`;
    await sql`delete from sessions where user_id = ${u.id}`;
    await startSession(u.id, u.workspace_id);
    return { ok: "Password changed. Other devices were signed out." };
  });
}
export async function openWorkspace(id: string, to?: unknown) {
  const u = await getUser();
  if (!u) redirect("/login");
  if ((await workspacesFor(u)).some((w) => w.id === uuid(id))) await switchWorkspace(id);
  redirect(typeof to === "string" && /^\/[a-z][a-z/]*$/.test(to) ? to : "/dashboard");
}
