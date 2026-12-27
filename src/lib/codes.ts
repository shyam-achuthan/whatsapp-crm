import { createHmac, randomBytes } from "node:crypto";
import { decrypt, encrypt, safeEqual, sha256 } from "./crypto";
import { sql, type Db } from "./db";
import { UserError } from "./outbound";

/** Sign-in codes that change every 30 seconds (RFC 6238), as every authenticator app makes them. */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", TRIES = 10;
export function base32(b: Buffer) {
  let bits = "", out = "";
  for (const x of b) bits += x.toString(2).padStart(8, "0");
  for (let i = 0; i < bits.length; i += 5) out += ALPHABET[parseInt(bits.slice(i, i + 5).padEnd(5, "0"), 2)];
  return out;
}
export function codeAt(secret: Buffer, step: number) {
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", secret).update(n).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
export const stepNow = (now = Date.now()) => Math.floor(now / 30_000);
/** The step a code belongs to, one either side allowed for clocks that are a little off. Null when it's wrong. */
export function matchStep(secret: Buffer, code: string, now = Date.now()) {
  for (const s of [stepNow(now), stepNow(now) - 1, stepNow(now) + 1]) if (safeEqual(codeAt(secret, s), code)) return s;
  return null;
}
const tidy = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const newSpare = () => Array.from({ length: 10 }, () => randomBytes(5).toString("hex")).map((x) => `${x.slice(0, 5)}-${x.slice(5)}`);
const hashes = (l: string[]) => l.map((x) => sha256(`spare:${tidy(x)}`));

/** Starts set-up. Nothing changes for the person until confirmCodes has seen a right code. */
export async function beginCodes(userId: string) {
  const secret = randomBytes(20);
  const r = await sql`update users set totp_enc = ${encrypt(secret.toString("hex"))}, totp_step = 0 where id = ${userId} and totp_at is null returning email`;
  if (!r.length) throw new UserError("Sign-in codes are already on.");
  return { secret: base32(secret), email: r[0].email as string };
}
/** Counted before checking, so many tries at once can't get around the limit. */
async function count(userId: string) {
  const key = `code:${userId}`;
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${key}, 7))`;
    if ((await tx`select count(*)::int as n from login_attempts where key = ${key} and at > now() - interval '15 minutes'`)[0].n >= TRIES) throw new UserError("Too many wrong codes. Wait 15 minutes and try again.");
    await tx`insert into login_attempts (key) values (${key})`;
  });
  return () => sql`delete from login_attempts where key = ${key}`;
}
/** Accepts a current code once, or one of the spare codes. Returns how many spare codes are left when one was used. */
export async function checkCode(userId: string, raw: string): Promise<number | null> {
  const clear = await count(userId), code = tidy(raw);
  const left = await sql.begin(async (tx) => {
    const [u] = await tx`select totp_enc, totp_step, spare_codes from users where id = ${userId} and totp_enc is not null for update`;
    if (!u) throw new UserError("Start again: sign-in codes aren't set up.");
    if (/^\d{6}$/.test(code)) {
      const s = matchStep(Buffer.from(decrypt(u.totp_enc), "hex"), code);
      if (s === null) throw new UserError("That code isn't right. Check that your phone sets its time automatically.");
      if (s <= Number(u.totp_step)) throw new UserError("That code was already used. Wait for the next one.");
      await tx`update users set totp_step = ${s} where id = ${userId}`;
      return null;
    }
    const h = sha256(`spare:${code}`);
    if (!(u.spare_codes as string[]).includes(h)) throw new UserError("That code isn't right.");
    await tx`update users set spare_codes = array_remove(spare_codes, ${h}) where id = ${userId}`;
    return u.spare_codes.length - 1;
  });
  await clear();
  return left;
}
export async function confirmCodes(userId: string, raw: string) {
  if (!/^\s*\d{3}\s*\d{3}\s*$/.test(raw)) throw new UserError("Type the 6 digits from the app.");
  await checkCode(userId, raw);
  const list = newSpare();
  await sql`update users set totp_at = now(), spare_codes = ${hashes(list)} where id = ${userId}`;
  return list;
}
export async function renewSpare(userId: string) {
  const list = newSpare();
  await sql`update users set spare_codes = ${hashes(list)} where id = ${userId} and totp_at is not null`;
  return list;
}
export const clearCodes = (userId: string, db: Db = sql) => db`update users set totp_enc = null, totp_at = null, totp_step = 0, spare_codes = '{}' where id = ${userId}`;
