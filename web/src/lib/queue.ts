import { hostname } from "node:os";
import { sql, type Db, type Json } from "./db";

/** A container keeps its name when it restarts, so after a crash it recognises its own unfinished jobs. */
const ME = hostname();

export interface Job { id: string; kind: string; payload: any; group_key: string | null; attempts: number }
interface Opts { group?: string; delayMs?: number; priority?: number }

export async function enqueue(db: Db, kind: string, payload: object, o: Opts = {}) {
  await db`insert into jobs (kind, payload, group_key, priority, run_at)
    values (${kind}, ${sql.json(payload as Json)}, ${o.group ?? null}, ${o.priority ?? 0}, now() + ${(o.delayMs ?? 0) / 1000} * interval '1 second')`;
}

/**
 * Claims due jobs. Jobs sharing a group_key run strictly one at a time, in order, so a customer never sees
 * replies out of sequence. The advisory lock keeps that true with several workers.
 */
export async function claim(limit: number): Promise<Job[]> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(727001)`;
    // The AI and other people's servers can be slow, so neither may take all the room. The AI gets half, and one brand at most two at a time.
    const [{ n, ai }] = await tx`select count(*) filter (where kind = 'webhook_out')::int as n, count(*) filter (where kind = 'ai_reply')::int as ai from jobs where status = 'running' and kind in ('webhook_out', 'ai_reply')`;
    const room = Math.min(limit, AI_ROOM - ai);
    const answers = room < 1 ? [] : await tx<Job[]>`update jobs set status = 'running', locked_at = now(), locked_by = ${ME}, attempts = attempts + 1 where id in (
        select id from (select j.id, row_number() over (partition by j.payload->>'workspaceId' order by j.id) + (select count(*) from jobs k where k.kind = 'ai_reply' and k.status = 'running' and k.payload->>'workspaceId' is not distinct from j.payload->>'workspaceId') as turn
          from jobs j where j.kind = 'ai_reply' and j.status = 'pending' and j.run_at <= now()) q where turn <= ${AI_EACH} order by id limit ${room})
      returning id, kind, payload, group_key, attempts`;
    const take = (n: number) => n < 1 ? [] : tx<Job[]>`
      update jobs set status = 'running', locked_at = now(), locked_by = ${ME}, attempts = attempts + 1 where id in (
        select j.id from jobs j where j.status = 'pending' and j.run_at <= now() and j.kind not in ('ai_reply', 'webhook_out')
          and (j.group_key is null or not exists (
            select 1 from jobs k where k.group_key = j.group_key and (k.status = 'running' or (k.status = 'pending' and k.id < j.id))))
        order by j.priority desc, j.id limit ${n})
      returning id, kind, payload, group_key, attempts`;
    // One slow or dead address must not hold up everyone else's, so each gets one at a time, and what is new goes before what keeps failing.
    const post = (n: number) => n < 1 ? [] : tx<Job[]>`
      update jobs set status = 'running', locked_at = now(), locked_by = ${ME}, attempts = attempts + 1 where id in (
        select id from (select distinct on (j.payload->>'endpointId') j.id, j.attempts from jobs j where j.kind = 'webhook_out' and j.status = 'pending' and j.run_at <= now()
          and not exists (select 1 from jobs k where k.kind = 'webhook_out' and k.status = 'running' and k.payload->>'endpointId' = j.payload->>'endpointId') order by j.payload->>'endpointId', j.attempts, j.id) q order by attempts, id limit ${n})
      returning id, kind, payload, group_key, attempts`;
    const mine = [...answers, ...(await take(limit - answers.length))];
    return [...mine, ...(await post(Math.min(limit - mine.length, OUTSIDE - n)))];
  }) as Promise<Job[]>;
}
const OUTSIDE = 3, AI_ROOM = Math.max(1, Math.floor(Number(process.env.WORKER_CONCURRENCY ?? 8) / 2)), AI_EACH = 2, SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;
/** Someone else's server can be down for a night, and a key can expire in it. A customer's photo is worth as much patience. These waits add up to about a day. */
const SLOW_WAITS = [5 * SEC, 30 * SEC, 2 * MIN, 10 * MIN, 30 * MIN, HOUR, 2 * HOUR, 4 * HOUR, 8 * HOUR, 8 * HOUR];
export const finish = (id: string) => sql`delete from jobs where id = ${id}`;

export class RetryLater extends Error {
  /** hold = waiting on something expected, so it doesn't use up an attempt. */
  constructor(message: string, public delayMs?: number, public hold = false) { super(message); }
}
const MAX_ATTEMPTS = 6;
export async function fail(job: Job, err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  const hold = err instanceof RetryLater && err.hold;
  const waits = ["webhook_out", "media"].includes(job.kind) ? SLOW_WAITS : null, dead = !hold && job.attempts >= (waits ? waits.length + 1 : MAX_ATTEMPTS);
  const delay = (err instanceof RetryLater && err.delayMs) || waits?.[job.attempts - 1] || Math.min(2 ** job.attempts * 1000, 300_000);
  await sql`update jobs set status = ${dead ? "failed" : "pending"}, error = ${msg.slice(0, 1000)}, locked_at = null, attempts = attempts - ${hold ? 1 : 0},
    run_at = now() + ${delay / 1000} * interval '1 second' where id = ${job.id}`;
  return dead;
}
/** For work that must be written down. Keeps trying while the database is away, up to five minutes. */
export async function persist<T>(fn: () => Promise<T>, wait = 2000): Promise<T> {
  for (let i = 0; ; i++) try { return await fn(); } catch (e) { if (i * wait > 300_000) throw e; console.error("[database] will try again:", (e as Error).message); await new Promise((r) => setTimeout(r, wait)); }
}
export const reclaimOwn = (me = ME) => sql`update jobs set status = 'pending', locked_at = null where status = 'running' and locked_by = ${me}`;
/** Tries again to fetch files customers sent. They stay with Meta for a while, so a late fix still saves them. */
export async function retryMedia(db: Db, wsId?: string) {
  const back = await db`update jobs j set status = 'pending', attempts = 0, run_at = now(), locked_at = null from messages m where j.kind = 'media' and j.status in ('failed','pending') and m.id = (j.payload->>'messageId')::uuid and m.media_file is null ${wsId ? db`and m.workspace_id = ${wsId}` : db``} returning m.id`;
  if (back.length) await db`update messages set error = null where id = any(${back.map((r) => r.id as string)}::uuid[])`;
  return back.length;
}
/** Returns jobs held by a crashed worker to the queue. */
export const reclaimStale = () => sql`update jobs set status = 'pending', locked_at = null where status = 'running' and locked_at < now() - interval '5 minutes'`;
