import { EventEmitter } from "node:events";
import { sql } from "./db";

/** One Postgres LISTEN connection per web process, fanned out to that process's browser tabs. */
const g = globalThis as unknown as { __live?: { bus: EventEmitter; ready: Promise<unknown> } };
function live() {
  if (!g.__live) {
    const bus = new EventEmitter().setMaxListeners(0);
    const ready = sql.listen("crm", (raw) => { const e = JSON.parse(raw); bus.emit(e.w, { conversation: e.c, users: e.u, text: e.m }); });
    ready.catch(() => { g.__live = undefined; });
    g.__live = { bus, ready };
  }
  return g.__live;
}
export async function subscribe(workspaceId: string, fn: (e: { conversation?: string; users?: string[]; text?: string }) => void) {
  const { bus, ready } = live();
  await ready;
  bus.on(workspaceId, fn);
  return () => void bus.off(workspaceId, fn);
}
