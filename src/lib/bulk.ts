import type { TransactionSql } from "postgres";
import { seesChat, type Viewer } from "./access";
import { closedWaiting, isHuman, stopClock } from "./clock";
import type { Db } from "./db";
import { alertUsers, notify } from "./events";
import { UserError } from "./outbound";
import { handover } from "./routing";
import type { Conversation, Workspace } from "./types";

export const BULK = 200;
/** Only open chats this person may see, locked in a fixed order so two people doing this at once don't block each other. */
const chosen = (db: Db, c: Viewer, ids: string[]) => db<Conversation[]>`select v.* from conversations v where v.id = any(${ids.slice(0, BULK)}::uuid[]) and v.workspace_id = ${c.ws.id} and v.status = 'open' and ${seesChat(c, db)} order by v.id for update of v`;

/** Passes chats on. Each new person hears about it once, however many they get. */
export async function passMany(db: TransactionSql, c: Viewer, ids: string[], o: { userId?: string; teamId?: string; transfer?: boolean; note: (id: string) => string; mine?: boolean }) {
  const got = new Map<string, number>(); let passed = 0, skipped = 0, stuck: UserError | null = null;
  for (const v of await chosen(db, c, ids)) {
    if ((o.mine && v.assignee_id !== c.user.id) || (o.userId && v.assignee_id === o.userId && (!o.transfer || v.owner_id === o.userId))) { skipped++; continue; }
    let to: string;
    // One chat nobody can take, such as the only receptionist's own, mustn't hold up the rest.
    try { to = await db.savepoint((sp) => handover(sp, v, { userId: o.userId, teamId: o.teamId, transfer: !!o.transfer, note: o.note(v.id), by: c.user.id, quiet: true })) as string; }
    catch (e) { if (!(e instanceof UserError)) throw e; stuck = e; skipped++; continue; }
    got.set(to, (got.get(to) ?? 0) + 1); passed++;
  }
  if (!passed && stuck) throw stuck;
  for (const [who, n] of got) if (who !== c.user.id) await alertUsers(db, c.ws.id, undefined, [who], n === 1 ? "A chat was passed to you" : `${n} chats were passed to you`);
  if (passed) await notify(db, c.ws.id);
  return { passed, skipped };
}
/** Closes chats without writing to anyone. Customers who still wait are left open unless asked, and a late one counts as missed. */
export async function closeMany(db: Db, c: Viewer & { ws: Workspace }, ids: string[], waitingToo: boolean) {
  let closed = 0, kept = 0;
  for (const v of await chosen(db, c, ids)) {
    if ((v.waiting_since || v.needs_human) && isHuman(c.ws, v) && !waitingToo) { kept++; continue; }
    await db`update conversations set status = 'closed', needs_human = false, unread = 0 where id = ${v.id}`;
    await closedWaiting(db, c.ws, v, c.user.id);
    await stopClock(db, v.id);
    closed++;
  }
  if (closed) await notify(db, c.ws.id);
  return { closed, kept };
}
