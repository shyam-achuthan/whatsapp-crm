import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import type { Db } from "./db";

const ROOT = resolve(/* turbopackIgnore: true */ process.env.DATA_DIR ?? "./data");
export const MAX_UPLOAD = 16 * 1024 * 1024;

export async function saveFile(folder: string, data: Uint8Array): Promise<string> {
  const name = `${folder}/${randomUUID()}`;
  await mkdir(join(ROOT, folder), { recursive: true });
  await writeFile(join(ROOT, name), data);
  return name;
}
export async function loadFile(name: string): Promise<Buffer> {
  const p = resolve(ROOT, name);
  if (!p.startsWith(ROOT + sep)) throw new Error("Invalid path");
  return readFile(p);
}
/** Removes files whose message was deleted. */
export async function sweepFiles(db: Db) {
  const gone = await db<{ name: string }[]>`select name from dead_files order by at limit 500`;
  for (const { name } of gone) {
    const p = resolve(ROOT, name);
    if (p.startsWith(ROOT + sep) && !(await db`select 1 from messages where media_file = ${name} union all select 1 from broadcasts where file = ${name} union all select 1 from later_messages where file = ${name} union all select 1 from templates where file = ${name} union all select 1 from quick_replies where file = ${name} limit 1`).length) await rm(p, { force: true });
    await db`delete from wa_uploads where file = ${name} and at < now() - interval '30 days'`;
    await db`delete from dead_files where name = ${name}`;
  }
  return gone.length;
}
/** The only types a browser may open on our address. Compared whole, because "image/png,text/html" starts like a picture and runs as a page. */
const SHOWN = /^(image\/(png|jpeg|webp|gif)|audio\/(ogg|mpeg|mp4|aac|amr|webm|wav|x-m4a)|video\/(mp4|3gpp|webm))$/;
export function safeType(raw: string | null | undefined): { type: string; inline: boolean } {
  const type = (raw ?? "").split(";")[0].trim().toLowerCase(), inline = SHOWN.test(type);
  return { type: inline ? type : "application/octet-stream", inline };
}
/** What is stored and passed on about a file: one plain type, or none. */
export const plainType = (raw: string | null | undefined) => { const t = (raw ?? "").trim(); return /^[\w.+-]+\/[\w.+-]+(\s*;[^,]*)?$/.test(t) ? t : "application/octet-stream"; };
/** Sent with every file, so even one that gets past the checks can't run a script here. */
export const FILE_HEADERS = { "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" };
/** Identifies images by content, not by the name or type a client claims. SVG is excluded because it can run scripts. */
export function sniffImage(b: Uint8Array): string | null {
  const h = Buffer.from(b.subarray(0, 12));
  if (h.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) return "image/jpeg";
  if (h.toString("latin1", 0, 4) === "RIFF" && h.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}
/** Everything saved for one workspace. The name is checked, because this removes a whole folder. */
export const removeFolder = async (id: string) => { if (/^[0-9a-f-]{36}$/.test(id)) await rm(join(ROOT, id), { recursive: true, force: true }); };
export const removeFile = (name: string) => rm(resolve(ROOT, name), { force: true });
