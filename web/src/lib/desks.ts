import { hashPassword, verifyPassword } from "./crypto";
import { sql, type Db } from "./db";
import { UserError } from "./outbound";

export interface Desk { id: string; workspace_id: string; name: string; lock_mins: number }
export const PIN_TRIES = 5;
/** Looks up who a session belongs to. A PIN session is held to agent rights in the desk's own workspace. */
export async function whoIs(tokenHash: string, db: Db = sql) {
  const [u] = await db<{ id: string; name: string; email: string; is_agency_admin: boolean; workspace_id: string | null; pin: boolean; codes: boolean; only: string | null; desk: string | null; lock_mins: number | null }[]>`
    select u.id, u.name, u.email, u.is_agency_admin and not s.pin as is_agency_admin, coalesce(case when s.pin then d.workspace_id end, s.workspace_id) as workspace_id, s.pin, u.totp_at is not null as codes, case when s.pin then d.workspace_id end as only, d.name as desk, d.lock_mins
    from sessions s join users u on u.id = s.user_id left join desks d on d.id = s.desk_id where s.token_hash = ${tokenHash} and s.expires_at > now()`;
  return u ?? null;
}
export const deskByToken = async (tokenHash: string, db: Db = sql) => (await db<Desk[]>`select d.id, d.workspace_id, d.name, d.lock_mins from desks d join workspaces w on w.id = d.workspace_id where d.token_hash = ${tokenHash} and w.active`)[0] ?? null;
/** Agents who set a PIN. Admins always use their password, because a PIN is easy to watch over someone's shoulder. */
export const deskPeople = (deskWs: string, db: Db = sql) => db<{ id: string; name: string }[]>`select u.id, u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${deskWs} and m.role = 'agent' and m.pin_hash is not null order by u.name`;

export async function savePin(wsId: string, userId: string, pin: string, db: Db = sql) {
  if (!/^\d{4}$/.test(pin)) throw new UserError("Use exactly 4 digits.");
  if (/^(\d)\1{3}$/.test(pin) || "01234567890".includes(pin) || "09876543210".includes(pin)) throw new UserError("That PIN is too easy to guess. Choose another.");
  const r = await db`update memberships set pin_hash = ${await hashPassword(pin)}, pin_fails = 0 where workspace_id = ${wsId} and user_id = ${userId} and role = 'agent'`;
  if (!r.count) throw new UserError("PINs are for agents. Admins sign in with their password.");
}
/** Counts the try before checking it, so many tries at once can't get around the limit. */
export async function checkPin(desk: Desk, userId: string, pin: string, db: Db = sql) {
  const [m] = await db`update memberships set pin_fails = pin_fails + 1 where workspace_id = ${desk.workspace_id} and user_id = ${userId} and role = 'agent' and pin_hash is not null and pin_fails < ${PIN_TRIES} returning pin_hash, pin_fails`;
  if (!m) throw new UserError("This PIN is locked. Sign in with your password to unlock it.");
  if (!(await verifyPassword(pin, m.pin_hash))) throw new UserError(m.pin_fails >= PIN_TRIES ? "This PIN is now locked. Sign in with your password to unlock it." : `Wrong PIN. ${PIN_TRIES - m.pin_fails} ${PIN_TRIES - m.pin_fails === 1 ? "try" : "tries"} left.`);
  await db`update memberships set pin_fails = 0 where workspace_id = ${desk.workspace_id} and user_id = ${userId}`;
}
