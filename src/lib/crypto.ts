import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

function appKey(): Buffer {
  const k = process.env.APP_KEY ?? "";
  if (!/^[0-9a-f]{64}$/i.test(k)) throw new Error("APP_KEY must be 64 hex characters. Run scripts/setup.sh to generate one.");
  return Buffer.from(k, "hex");
}
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", appKey(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString("base64");
}
export function decrypt(enc: string): string {
  const b = Buffer.from(enc, "base64");
  const d = createDecipheriv("aes-256-gcm", appKey(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
export const hmac = (secret: string, body: string | Buffer) => createHmac("sha256", secret).update(body).digest("hex");
export const token = (bytes = 32) => randomBytes(bytes).toString("base64url");

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const derive = (pw: string, salt: Buffer, opts: ScryptOptions) =>
  new Promise<Buffer>((ok, no) => scrypt(pw, salt, 32, opts, (e, k) => (e ? no(e) : ok(k))));
const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(pw, salt, COST)).toString("hex")}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(":");
  return safeEqual((await derive(pw, Buffer.from(salt, "hex"), COST)).toString("hex"), key);
}
