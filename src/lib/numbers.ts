import { alertAgency } from "./agency";
import { NOT_YET } from "./golive";
import { sql } from "./db";
import { emit } from "./outgoing-webhooks";
import { alertAdmins } from "./routing";
import type { PhoneLine, Workspace } from "./types";
import { DOWN_CODES, getNumber, MetaError } from "./whatsapp";

/** Flags a number that can't send and tells the admins once. */
export async function markDown(line: Pick<PhoneLine, "id" | "workspace_id" | "label">, note: string) {
  const [changed] = await sql`update numbers set health = 'down', health_note = ${note.slice(0, 300)} where id = ${line.id} and health <> 'down' returning id`;
  if (!changed) return;
  await alertAdmins(sql, line.workspace_id, `${line.label} can't send messages: ${note}`);
  await alertAgency(sql, line.workspace_id, `${line.label} can't send messages`);
  await emit(sql, line.workspace_id, "number.down", { number_id: line.id, label: line.label, reason: note });
}
const BAD = new Set(["BANNED", "RESTRICTED", "DISCONNECTED", "MIGRATED", "DELETED"]);
/** Asks Meta about every connected number, so a problem shows up before a customer notices. */
export async function checkNumbers() {
  await checkHooks();
  const lines = await sql<PhoneLine[]>`select n.* from numbers n join workspaces w on w.id = n.workspace_id where w.active and w.wa_mode = 'cloud' and n.active and n.phone_number_id is not null`;
  for (const n of lines) {
    const [ws] = await sql<Workspace[]>`select * from workspaces where id = ${n.workspace_id}`;
    try {
      const m = await getNumber(ws, n.phone_number_id!);
      await sql`update numbers set quality = ${m.quality_rating ?? null}, meta_status = ${m.status ?? null} where id = ${n.id}`;
      if (m.status && BAD.has(m.status)) await markDown(n, `Meta says this number is ${m.status.toLowerCase()}`);
      else if (m.status === "PENDING") await markDown(n, NOT_YET);
      else if (n.health === "down") await sql`update numbers set health = 'ok', health_note = null where id = ${n.id}`;
    } catch (e) {
      if (e instanceof MetaError && e.code && DOWN_CODES.has(e.code)) await markDown(n, e.message);
      else console.error("[numbers]", n.label, (e as Error).message);
    }
  }
}

/** Meta reaches us, but every message is refused because the app secret is wrong. Without this, the inbox would just look quiet. Anyone can send a forged webhook, so a few refusals in a row are needed. */
export async function checkHooks() {
  const bad = await sql`select id from workspaces where active and wa_mode = 'cloud' and hook_bad_n >= 3 and hook_bad_at > now() - interval '1 hour'`;
  for (const w of bad) {
    const [mine] = await sql`insert into app_state (name) values (${`refused:${w.id}`}) on conflict (name) do update set at = now() where app_state.at < now() - interval '1 day' returning name`;
    if (!mine) continue;
    await alertAdmins(sql, w.id, "Customer messages are being refused. The app secret in Settings, WhatsApp doesn't match Meta's");
    await alertAgency(sql, w.id, "Customer messages are being refused, because the app secret doesn't match");
  }
}
