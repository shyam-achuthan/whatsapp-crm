import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cache } from "react";
import { sql } from "./db";
import { decrypt, encrypt, hmac, safeEqual, sha256, token } from "./crypto";
import { deskByToken, whoIs, type Desk } from "./desks";
import { deviceName, network } from "./util";
import type { Module } from "./modules";
import type { Role, Workspace } from "./types";

const COOKIE = "crm_session", DESK = "crm_desk", HALF = "crm_step", KNOWN = "crm_known";
const DAYS = 30;
export interface User { id: string; name: string; email: string; is_agency_admin: boolean; /** Uses sign-in codes. */ codes?: boolean; pin?: boolean; /** The one workspace a PIN session may open. */ only?: string | null; desk?: string | null; lock_mins?: number | null }
/** leads: groups this person leads. */
export interface Ctx { user: User; ws: Workspace; role: Role; leads: string[]; /** An admin who has to turn on sign-in codes before using admin rights here. */ held?: boolean }

/** The sidebar and branding live in a cached layout, so drop it whenever the person or brand changes. */
const freshLayout = () => revalidatePath("/", "layout");

/** The phone app has no cookies. It sends the same kind of session in a header, which another website can't make a browser do. */
const bearer = async () => /^Bearer ([\w-]{20,100})$/.exec((await headers()).get("authorization") ?? "")?.[1];
const sessionToken = async () => (await bearer()) ?? (await cookies()).get(COOKIE)?.value ?? "";
/** Signs the phone app in. Returns what it has to send from now on. */
export async function startApp(userId: string, workspaceId: string | null, device: string) {
  const t = token();
  await sql`delete from sessions where expires_at < now()`;
  await sql`insert into sessions (token_hash, user_id, workspace_id, device, expires_at) values (${sha256(t)}, ${userId}, ${workspaceId}, ${device}, now() + ${DAYS} * interval '1 day')`;
  return { token: t, known: knownMark((await sql`select email from users where id = ${userId}`)[0].email) };
}
/** An app that is used stays signed in. One left in a drawer for a month doesn't. */
export const extendApp = async () => sql`update sessions set expires_at = now() + ${DAYS} * interval '1 day', seen_at = now() where token_hash = ${await sessionHash()} and desk_id is null and expires_at > now() and expires_at < now() + ${DAYS - 1} * interval '1 day'`;

/** On a shared screen every sign-in ends by itself. Activity keeps extending it, see /api/desk. */
export const sessionHash = async () => sha256(await sessionToken());
export async function startSession(userId: string, workspaceId: string | null, pin = false) {
  const t = token(), desk = await currentDesk();
  await sql`delete from sessions where expires_at < now()`;
  await sql`insert into sessions (token_hash, user_id, workspace_id, desk_id, pin, device, expires_at) values (${sha256(t)}, ${userId}, ${workspaceId}, ${desk?.id ?? null}, ${pin}, ${desk?.name ?? deviceName((await headers()).get("user-agent") ?? "")}, now() + ${desk ? desk.lock_mins + 1 : DAYS * 1440} * interval '1 minute')`;
  const https = (await headers()).get("x-forwarded-proto") === "https";
  (await cookies()).set(COOKIE, t, { httpOnly: true, sameSite: "lax", secure: https, path: "/", maxAge: DAYS * 86400 });
  if (!pin) await remember((await sql`select email from users where id = ${userId}`)[0].email, https);
  freshLayout();
}
/** The password was right, but the code is still missing. Lives in a sealed cookie for ten minutes and stops working when the password changes. */
export async function sealHalf(userId: string, ws: string | null, to: string) {
  const [u] = await sql`select password_hash from users where id = ${userId}`;
  return encrypt(JSON.stringify({ id: userId, ws, to, pw: sha256(u.password_hash), until: Date.now() + 600_000 }));
}
export async function askCode(userId: string, ws: string | null, to: string) {
  (await cookies()).set(HALF, await sealHalf(userId, ws, to), { httpOnly: true, sameSite: "lax", secure: (await headers()).get("x-forwarded-proto") === "https", path: "/", maxAge: 600 });
  redirect("/login/code");
}
export async function halfway(sealed?: string): Promise<{ id: string; ws: string | null; to: string; name: string } | null> {
  try {
    const h = JSON.parse(decrypt(sealed ?? (await cookies()).get(HALF)?.value ?? ""));
    const [u] = await sql`select name, password_hash from users where id = ${h.id}`;
    return h.until > Date.now() && u && sha256(u.password_hash) === h.pw ? { id: h.id, ws: h.ws, to: h.to, name: u.name } : null;
  } catch { return null; }
}
export const dropHalf = async () => { (await cookies()).delete(HALF); };
export const currentDesk = cache(async (): Promise<Desk | null> => { const t = (await cookies()).get(DESK)?.value; return t ? deskByToken(sha256(t)) : null; });
/** Marks this browser as a shared screen, or forgets it. */
export async function setDesk(t: string | null) {
  const jar = await cookies();
  if (t) jar.set(DESK, t, { httpOnly: true, sameSite: "lax", secure: (await headers()).get("x-forwarded-proto") === "https", path: "/", maxAge: 400 * 86400 }); else jar.delete(DESK);
}
export async function touchSession() {
  const t = (await cookies()).get(COOKIE)?.value ?? "";
  const r = await sql`update sessions s set expires_at = now() + (d.lock_mins + 1) * interval '1 minute' from desks d where d.id = s.desk_id and s.token_hash = ${sha256(t)} and s.expires_at > now()`;
  return r.count > 0;
}
export async function endSession() {
  const jar = await cookies();
  const t = await sessionToken();
  if (t) await sql`delete from sessions where token_hash = ${sha256(t)}`;
  jar.delete(COOKIE);
  freshLayout();
}
/** Where the request comes from, as the nearest proxy saw it. The entries before the last can be made up by the sender. */
export const cameFrom = async () => network(((await headers()).get("x-forwarded-for") ?? "").split(",").at(-1)!.trim());
/** Marks a browser where someone signed in with their password. Strangers guessing can't use up the tries of a browser that is known. */
const knownMark = (email: string) => hmac(process.env.APP_KEY ?? "", `known:${email}`).slice(0, 32);
export const knownHere = async (email: string, mark?: string) => (mark ?? (await cookies()).get(KNOWN)?.value ?? "").split(".").some((m) => safeEqual(m, knownMark(email)));
async function remember(email: string, secure: boolean) {
  const jar = await cookies(), mark = knownMark(email), rest = (jar.get(KNOWN)?.value ?? "").split(".").filter((m) => /^[0-9a-f]{32}$/.test(m) && m !== mark);
  jar.set(KNOWN, [mark, ...rest].slice(0, 8).join("."), { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 400 * 86400 });
}
/** Writes a change to how someone signs in to the access record of every brand they are in. */
export const note = (userId: string, kind: string, detail = "") => sql`insert into access_log (workspace_id, user_id, user_name, kind, detail) select m.workspace_id, u.id, u.name, ${kind}, ${detail} from memberships m join users u on u.id = m.user_id where m.user_id = ${userId}`;
export async function switchWorkspace(workspaceId: string) {
  const t = await sessionToken();
  await sql`update sessions set workspace_id = ${workspaceId} where token_hash = ${sha256(t)}`;
  freshLayout();
}

export const getUser = cache(async (): Promise<(User & { workspace_id: string | null }) | null> => {
  const t = await sessionToken();
  if (!t) return null;
  return whoIs(sha256(t));
});

/** Workspaces this person may open. Company admins act as owner everywhere. */
export const workspacesFor = cache(async (u: User) =>
  sql<{ id: string; brand_name: string; role: Role }[]>`select w.id, w.brand_name, coalesce(m.role, 'owner') as role from workspaces w
    left join memberships m on m.workspace_id = w.id and m.user_id = ${u.id}
    where ${u.only ? sql`w.id = ${u.only} and` : sql``} ${u.is_agency_admin ? sql`true` : sql`m.user_id is not null and w.active`} order by w.created_at`);

export const getCtx = cache(async (): Promise<Ctx | null> => {
  const u = await getUser();
  if (!u) return null;
  const list = await workspacesFor(u);
  const cur = list.find((w) => w.id === u.workspace_id) ?? list[0];
  if (!cur) return null;
  const [ws] = await sql<Workspace[]>`select * from workspaces where id = ${cur.id}`;
  const led = await sql`select team_id from team_members where workspace_id = ${cur.id} and user_id = ${u.id} and lead`;
  const held = ws.admin_codes && !u.codes && !u.pin && cur.role !== "agent";
  return { user: u, ws, held, role: u.pin || held ? "agent" : cur.role, leads: led.map((r) => r.team_id) };
});

const LEVEL: Record<Role, number> = { agent: 0, admin: 1, owner: 2 };
export const can = (role: Role, min: Role) => LEVEL[role] >= LEVEL[min];

/** Every page, action and API route starts here. */
export async function requireCtx(min: Role = "agent"): Promise<Ctx> {
  const c = await getCtx();
  if (!c) redirect((await getUser()) ? "/company" : "/login");
  if (!can(c.role, min)) redirect("/inbox");
  return c;
}
/** For pages a company can hide from a brand. */
export async function requireModule(m: Module, min: Role = "agent"): Promise<Ctx> {
  const c = await requireCtx(min);
  if (c.ws.hidden.includes(m) && !c.user.is_agency_admin) redirect("/dashboard");
  return c;
}
/** A company admin can open every brand and take its data out. So if one brand asks its admins for sign-in codes, company rights need them as well. */
export const agencyHeld = cache(async (u: User) => u.is_agency_admin && !u.codes && (await sql`select 1 from workspaces where admin_codes limit 1`).length > 0);
export async function requireAgency(): Promise<User> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (!u.is_agency_admin) redirect("/inbox");
  if (await agencyHeld(u)) redirect("/account#codes");
  return u;
}
/** Workspace whose custom domain is being visited, for branded sign-in pages. */
export async function brandForHost(slug?: string): Promise<Pick<Workspace, "id" | "brand_name" | "brand_color" | "logo_file"> | null> {
  const host = ((await headers()).get("host") ?? "").split(":")[0].toLowerCase();
  const [w] = await sql<Workspace[]>`select id, brand_name, brand_color, logo_file from workspaces where active and (domain = ${host} or slug = ${slug ?? ""}) order by (domain = ${host}) desc nulls last limit 1`;
  if (w) return w;
  // With one business on this installation, its people see their own brand without a special link.
  const all = await sql<Workspace[]>`select id, brand_name, brand_color, logo_file from workspaces limit 2`;
  return all.length === 1 ? all[0] : null;
}
