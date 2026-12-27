import type { Db } from "./db";

/** The customer's time zone. Expects contacts as c and workspaces as w. The rule itself is zone_of() in migration 025. */
export const theirZone = (db: Db) => db`zone_of(c.timezone, c.wa_id, w.timezone, w.dial_code)`;
export async function zoneFor(db: Db, contactId: string): Promise<string> {
  const [r] = await db<{ zone: string }[]>`select ${theirZone(db)} as zone from contacts c join workspaces w on w.id = c.workspace_id where c.id = ${contactId}`;
  return r.zone;
}
const clock = (zone: string, at: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);
/** Two names can show the same time, such as Dubai and Muscat. */
export const sameTime = (a: string, b: string, at = new Date()) => clock(a, at) === clock(b, at);
export const place = (zone: string) => zone.split("/").at(-1)!.replace(/_/g, " ");
export const timeThere = (zone: string, at: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true }).format(at);
