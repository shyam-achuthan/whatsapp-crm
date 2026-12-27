import { removePerson } from "./access";
import type { Db } from "./db";
import { UserError } from "./outbound";
import type { Workspace } from "./types";
import type { MetaNumber } from "./whatsapp";

/** People who only exist in the demo store. Real chats must never be routed to them. */
export const DEMO_PEOPLE = ["priya@example.com", "rahul@example.com", "neha@example.com"];
export const DEMO_ANSWERS = { deliver: "Yes! We deliver on both Saturday and Sunday.", returns: "You can return unused items within 7 days of delivery.", pay: "We accept UPI, cards and cash on delivery." };
const practice = (db: Db) => db`source in ('demo','simulator')`;

/** What was made up while trying things out. */
export async function practiceData(db: Db, wsId: string) {
  const [r] = await db<{ contacts: number; people: string[]; answers: number }[]>`select (select count(*)::int from contacts where workspace_id = ${wsId} and ${practice(db)}) as contacts,
    (select coalesce(array_agg(u.name order by u.name), '{}') from memberships m join users u on u.id = m.user_id where m.workspace_id = ${wsId} and u.email = any(${DEMO_PEOPLE})) as people,
    (select count(*)::int from faqs where workspace_id = ${wsId} and answer = any(${Object.values(DEMO_ANSWERS)})) as answers`;
  return { ...r };
}
export const NOT_YET = "it isn't registered with WhatsApp yet";
const health = (db: Db, m: MetaNumber) => m.status === "PENDING" ? db`meta_status = ${m.status}, health = 'down', health_note = ${NOT_YET}` : m.status === "CONNECTED" ? db`meta_status = ${m.status}, health = 'ok', health_note = null` : db`meta_status = ${m.status ?? null}`;
/** Matches Meta's numbers to ours. Numbers set up in the simulator are linked first, oldest first, so their group and owner carry over. */
export async function linkNumbers(db: Db, wsId: string, list: MetaNumber[], rename = false) {
  for (const m of list) {
    const [known] = await db`update numbers set display_phone = ${m.display_phone_number}, quality = ${m.quality_rating ?? null}, ${health(db, m)} where workspace_id = ${wsId} and phone_number_id = ${m.id} returning id`;
    if (known) continue;
    const label = m.verified_name || m.display_phone_number;
    const [spare] = await db`update numbers set phone_number_id = ${m.id}, display_phone = ${m.display_phone_number}, quality = ${m.quality_rating ?? null}, ${health(db, m)} ${rename ? db`, label = ${label}` : db``}
      where id = (select id from numbers where workspace_id = ${wsId} and phone_number_id is null order by is_default desc, created_at limit 1) returning id`;
    if (!spare) await db`insert into numbers (workspace_id, label, phone_number_id, display_phone, quality, meta_status, health, health_note, team_id) select ${wsId}, ${label}, ${m.id}, ${m.display_phone_number}, ${m.quality_rating ?? null}, ${m.status ?? null}, ${m.status === "PENDING" ? "down" : "ok"}, ${m.status === "PENDING" ? NOT_YET : null}, id from teams where workspace_id = ${wsId} and is_default`;
  }
}
/** Switches to real numbers. clean = also clear out what was made up, so no customer waits for someone who doesn't exist. */
export async function goLive(db: Db, ws: Workspace, by: string, list: MetaNumber[], clean: boolean) {
  const [member] = await db`select 1 from memberships where workspace_id = ${ws.id} and user_id = ${by}`;
  if (clean) {
    const people = await db`select m.user_id as id from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} and u.email = any(${DEMO_PEOPLE})`;
    if (people.some((p) => p.id === by)) throw new UserError("You're signed in as a demo person. Sign in with your own account to connect WhatsApp.");
    await db`delete from contacts where workspace_id = ${ws.id} and ${practice(db)}`;
    for (const p of people) await removePerson(db, ws.id, p.id, member ? by : null);
    await db`update faqs set answer = '[Add your answer]' where workspace_id = ${ws.id} and answer = any(${Object.values(DEMO_ANSWERS)})`;
  }
  await linkNumbers(db, ws.id, list, clean);
  if (clean) {
    // Pretend numbers that weren't needed for a real one, unless a real contact has a chat on them.
    await db`delete from numbers n where workspace_id = ${ws.id} and phone_number_id is null and not is_default and not exists (select 1 from conversations v where v.number_id = n.id)`;
    if (member) await db`insert into team_members (team_id, workspace_id, user_id) select t.id, t.workspace_id, ${by} from teams t where t.workspace_id = ${ws.id} and not exists (select 1 from team_members x where x.team_id = t.id) and (t.is_default or exists (select 1 from numbers n where n.team_id = t.id)) on conflict do nothing`;
  }
  await db`update workspaces set connected_at = coalesce(connected_at, now()) where id = ${ws.id}`;
}
