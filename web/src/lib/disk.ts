import { statfs } from "node:fs/promises";
import { alarm } from "./alarm";
import { sql } from "./db";
import { enqueue } from "./queue";

/** Space left where the files are kept. In Docker that is normally the same disk as the database. */
export async function disk() {
  try { const s = await statfs(process.env.DATA_DIR ?? "./data"), free = s.bavail * s.bsize, total = s.blocks * s.bsize; return { free, total, low: free < 5e9 && free < total * 0.1 || free < 2e9 }; } catch { return null; }
}
export const size = (b: number) => (b >= 1e12 ? `${(b / 1e12).toFixed(1)} TB` : b >= 1e10 ? `${Math.round(b / 1e9)} GB` : `${(b / 1e9).toFixed(1)} GB`);
/** Tells the company once a day while space is short. A full disk stops the database, and with it every brand. */
export async function watchDisk(look: typeof disk = disk) {
  const d = await look();
  if (!d?.low) return;
  const [mine] = await sql`insert into app_state (name) values ('disk') on conflict (name) do update set at = now() where app_state.at < now() - interval '1 day' returning name`;
  if (!mine) return;
  const [ws] = await sql`select id from workspaces order by created_at limit 1`, users = (await sql`select id from users where is_agency_admin`).map((u) => u.id as string);
  const text = `Only ${size(d.free)} of disk space is left. When it runs out, messages stop for every brand.`;
  await alarm(text);
  if (ws && users.length) await enqueue(sql, "push", { workspaceId: ws.id, users, agency: true, text }, { priority: 30 });
}
/** A nightly backup that never runs says nothing by itself. Once a day, from two days after the last one. */
export async function watchBackup() {
  const [b] = await sql`select coalesce((select at from app_state where name = 'backup'), (select min(created_at) from workspaces)) as at, exists (select 1 from app_state where name = 'backup') as ever`;
  if (!b.at || +b.at > Date.now() - 48 * 3600_000) return;
  const [mine] = await sql`insert into app_state (name) values ('backup_late') on conflict (name) do update set at = now() where app_state.at < now() - interval '1 day' returning name`;
  if (!mine) return;
  const [ws] = await sql`select id from workspaces order by created_at limit 1`, users = (await sql`select id from users where is_agency_admin`).map((u) => u.id as string);
  const text = b.ever ? `The last backup was ${Math.floor((Date.now() - +b.at) / 86_400_000)} days ago. Check that the nightly one still runs.` : "Nothing has been backed up yet. Run ./scripts/backup.sh, then set it to run every night.";
  await alarm(text);
  if (ws && users.length) await enqueue(sql, "push", { workspaceId: ws.id, users, agency: true, text }, { priority: 30 });
}
