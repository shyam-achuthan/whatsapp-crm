import { hashPassword, sha256, token, verifyPassword } from "./crypto";
import { clearCodes } from "./codes";
import { sql, type Db } from "./db";
import { UserError } from "./outbound";

const TRIES = 10, PER_ADDRESS = 50, PER_ACCOUNT = 100;
let decoy: Promise<string> | undefined;
/** Counts the try before checking the password, so many tries at once can't get around the limit. Takes the same time whether or not the account exists. */
export async function authenticate(email: string, password: string, from = "", known = false) {
  // Counted per account and address together, so a stranger guessing can't keep the real person out. The wider limits stop many addresses, or many accounts.
  // A browser they signed in on before has tries of its own, so filling the wider limits doesn't stop them either.
  const mine = known ? `${email}|known` : `${email}|${from}`;
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${email}, 7))`;
    const [t] = await tx`select count(*) filter (where key = ${mine})::int as mine, count(*) filter (where key = ${`ip:${from}`})::int as address, count(*) filter (where key = ${`all:${email}`})::int as account from login_attempts where key in (${mine}, ${`ip:${from}`}, ${`all:${email}`}) and at > now() - interval '15 minutes'`;
    if (t.mine >= TRIES || (!known && ((from && t.address >= PER_ADDRESS) || t.account >= PER_ACCOUNT))) throw new UserError("Too many attempts. Wait 15 minutes, or ask your admin for a password link.");
    await tx`insert into login_attempts (key) select unnest(${known ? [mine] : [mine, `all:${email}`, ...(from ? [`ip:${from}`] : [])]}::text[])`;
  });
  const [u] = await sql`select id, password_hash from users where email = ${email}`;
  const ok = await verifyPassword(password, u?.password_hash ?? (await (decoy ??= hashPassword("decoy"))));
  if (!u || !ok) throw new UserError("Email or password is incorrect.");
  // Only this address is cleared. A right password must not wipe the count of someone else's guesses.
  await sql`delete from login_attempts where key = ${mine}`;
  if (known) return u.id as string;
  if (from) await sql`delete from login_attempts where ctid = (select ctid from login_attempts where key = ${`ip:${from}`} order by at desc limit 1)`;
  await sql`delete from login_attempts where ctid = (select ctid from login_attempts where key = ${`all:${email}`} order by at desc limit 1)`;
  return u.id as string;
}

/** A brand admin may only reset someone who works for that brand alone. Anyone else needs a company admin. */
async function mayReset(db: Db, wsId: string, userId: string, by: string) {
  const [t] = await db`select u.name, u.is_agency_admin, m.role, (select count(*)::int from memberships where user_id = u.id) as n,
      (select role from memberships where workspace_id = ${wsId} and user_id = ${by}) as mine, (select is_agency_admin from users where id = ${by}) as agency
    from users u join memberships m on m.user_id = u.id and m.workspace_id = ${wsId} where u.id = ${userId}`;
  if (!t) throw new UserError("That person isn't in this workspace.");
  if (t.agency) return t.name as string;
  if (t.is_agency_admin || t.n > 1) throw new UserError(`${t.name} also works outside this workspace, so ask a company admin to send the link.`);
  if (t.mine !== "owner" && (t.mine !== "admin" || t.role === "owner")) throw new UserError("Only an owner can do this for an owner.");
  return t.name as string;
}
async function issue(db: Db, o: { user: string; by: string; ws?: string; agency?: boolean }) {
  const t = token(24);
  await db`delete from resets where user_id = ${o.user}`; // Only the newest link works.
  await db`insert into resets (token_hash, user_id, workspace_id, agency, made_by) values (${sha256(t)}, ${o.user}, ${o.ws ?? null}, ${!!o.agency}, ${o.by})`;
  return `/reset/${t}`;
}
export async function resetLink(wsId: string, userId: string, by: string) {
  if (userId === by) throw new UserError("Change your own password under your name.");
  return sql.begin(async (tx) => ({ name: await mayReset(tx, wsId, userId, by), path: await issue(tx, { user: userId, ws: wsId, by }) }));
}
/** A company admin can do this for anyone, in any brand or in none. lock = the old password and every device stop now, not when the link is used. */
export async function agencyReset(userId: string, by: { id: string; name: string }, lock: boolean) {
  if (userId === by.id) throw new UserError("Change your own password under your name.");
  const dead = lock ? await hashPassword(token(32)) : null;
  return sql.begin(async (tx) => {
    const [u] = await tx`select name from users where id = ${userId} for update`, at = await tx`select workspace_id from memberships where user_id = ${userId}`;
    if (!u) throw new UserError("That account no longer exists.");
    if (dead) {
      await tx`update users set password_hash = ${dead} where id = ${userId}`;
      await tx`delete from sessions where user_id = ${userId}`;
      await tx`update memberships set pin_hash = null, pin_fails = 0 where user_id = ${userId}`;
    }
    for (const m of at) await tx`insert into access_log (workspace_id, user_id, user_name, kind, detail) values (${m.workspace_id}, ${by.id}, ${by.name}, 'password_link', ${u.name + (lock ? ", old password stopped" : "")})`;
    // Someone with one brand sees that brand's name and logo on the page.
    return { name: u.name as string, path: await issue(tx, { user: userId, ws: at.length === 1 ? at[0].workspace_id : undefined, by: by.id }) };
  });
}
/** Emails in an account were typed by whoever sent the invite, so a promotion only counts once the person has opened a link and chosen a new password. */
export async function agencyLink(email: string, by: string) {
  const [u] = await sql`select id, name, is_agency_admin from users where lower(email) = ${email.toLowerCase()}`;
  if (!u) throw new UserError("Nobody has an account with that email. Invite them to a brand first.");
  if (u.is_agency_admin) throw new UserError(`${u.name} can already open every brand.`);
  return { name: u.name as string, path: await issue(sql, { user: u.id, by, agency: true }) };
}
export async function readReset(raw: string, db: Db = sql) {
  const [r] = await db<{ user_id: string; workspace_id: string | null; agency: boolean; made_by: string; name: string; email: string }[]>`
    select r.user_id, r.workspace_id, r.agency, r.made_by, u.name, u.email from resets r join users u on u.id = r.user_id where r.token_hash = ${sha256(raw)} and r.expires_at > now()`;
  return r ?? null;
}
/** Uses the link: new password, every device signed out, PINs cleared. */
export async function useReset(raw: string, passwordHash: string) {
  return sql.begin(async (tx) => {
    await tx`select 1 from resets where token_hash = ${sha256(raw)} for update`;
    const r = await readReset(raw, tx);
    if (!r) throw new UserError("This link has expired or was already used. Ask for a new one.");
    // Checked again, because things may have changed since the link was made.
    if (!(await tx`select 1 from users where id = ${r.made_by} and is_agency_admin`).length) {
      if (r.agency) throw new UserError("The person who made this link can't give this access any more.");
      if (!r.workspace_id) throw new UserError("The person who made this link can't reset passwords any more. Ask for a new one.");
      await mayReset(tx, r.workspace_id, r.user_id, r.made_by);
    }
    await tx`delete from resets where user_id = ${r.user_id}`;
    await tx`update users set password_hash = ${passwordHash}, is_agency_admin = is_agency_admin or ${r.agency} where id = ${r.user_id}`;
    // Someone who lost their phone gets in with this link. A promotion isn't a lost phone, so it leaves the codes alone.
    if (!r.agency) await clearCodes(r.user_id, tx);
    await tx`delete from sessions where user_id = ${r.user_id}`;
    await tx`update memberships set pin_hash = null, pin_fails = 0 where user_id = ${r.user_id}`;
    await tx`delete from login_attempts where key = ${`all:${r.email}`} or starts_with(key, ${`${r.email}|`})`;
    await tx`insert into access_log (workspace_id, user_id, user_name, kind) select workspace_id, ${r.user_id}, ${r.name}, 'password' from memberships where user_id = ${r.user_id}`;
    return r;
  });
}
