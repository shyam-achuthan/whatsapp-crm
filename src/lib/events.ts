import type { Db } from "./db";
import { enqueue } from "./queue";

/** Tells open browser tabs to refresh. Delivered only when the surrounding transaction commits. */
export const notify = (db: Db, workspaceId: string, conversationId?: string) =>
  db`select pg_notify('crm', ${JSON.stringify({ w: workspaceId, c: conversationId })})`;

/** Refreshes everyone, and alerts the people named in open tabs and on their phones. */
export async function alertUsers(db: Db, workspaceId: string, conversationId: string | undefined, users: string[], text: string) {
  if (users.length && (await db`select 1 from push_devices where user_id = any(${users}::uuid[]) limit 1`).length) await enqueue(db, "push", { workspaceId, conversationId, users, text: text.slice(0, 200) }, { priority: 30 });
  await db`select pg_notify('crm', ${JSON.stringify({ w: workspaceId, c: conversationId, u: users.slice(0, 50), m: text.slice(0, 200) })})`;
}
