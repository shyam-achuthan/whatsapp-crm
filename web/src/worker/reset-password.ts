import { hashPassword, token } from "../lib/crypto";
import { sql } from "../lib/db";
const email = (process.env.EMAIL ?? "").trim().toLowerCase(), pw = token(9);
const [u] = await sql`update users set password_hash = ${await hashPassword(pw)}, totp_enc = null, totp_at = null, spare_codes = '{}' where email = ${email} returning id`;
if (u) { await sql`delete from sessions where user_id = ${u.id}`; await sql`delete from login_attempts where key = ${`all:${email}`} or starts_with(key, ${`${email}|`})`; console.log(`New password for ${email}: ${pw}`); }
else { console.error(`No user with the email ${email}`); process.exitCode = 1; }
await sql.end();
