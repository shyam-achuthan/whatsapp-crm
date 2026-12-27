import { askSolved } from "../lib/solved";
import { sql } from "../lib/db";
import { aiReply } from "../lib/ai";
import { sweepLater } from "../lib/later";
import { sweepNoReply } from "../lib/automations";
import { sweepBookings } from "../lib/bookings";
import { stopBroadcast, broadcastTick, startDue } from "../lib/broadcasts";
import { sweepArrivals, sweepHours } from "../lib/arrive";
import { sweepRenewals } from "../lib/renew";
import { sweepDue, sweepMorning } from "../lib/due";
import { eraseOld } from "../lib/keep";
import { sweepFiles } from "../lib/storage";
import { watchBackup, watchDisk } from "../lib/disk";
import { notify } from "../lib/events";
import { applyStatus, fetchMedia, lateStatus, processChange } from "../lib/inbound";
import { undelivered } from "../lib/clock";
import { closeMonths } from "../lib/game";
import { checkNumbers } from "../lib/numbers";
import { deliver } from "../lib/outbound";
import { deliverWebhook } from "../lib/outgoing-webhooks";
import { alertAgency } from "../lib/agency";
import { watchTemplates } from "../lib/templates";
import { sweepTools } from "../lib/tools";
import { sweepDesk } from "../lib/routing";
import { pushAlert } from "../lib/push";
import { claim, enqueue, fail, finish, persist, reclaimOwn, reclaimStale, type Job } from "../lib/queue";
import { watchdog } from "./watchdog";

const handlers: Record<string, (p: any) => Promise<unknown>> = {
  wa_change: processChange, wa_status: lateStatus, media: fetchMedia, broadcast: broadcastTick, webhook_out: deliverWebhook, ai_reply: aiReply, ask_solved: askSolved,
  push: (p) => pushAlert(p),
  send: (p) => deliver(p.messageId),
  sim_status: async (p) => {
    const [m] = await sql`select workspace_id, wa_message_id from messages where id = ${p.messageId}`;
    if (!m) return;
    await applyStatus(m.workspace_id, { id: m.wa_message_id, status: p.status });
    if (p.status === "delivered") await enqueue(sql, "sim_status", { ...p, status: "read" }, { delayMs: 1500 });
  },
};

const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY ?? 8);
let stopping = false, active = 0;
/** Finishing a job may free the next one in its line, so the loop looks again at once instead of waiting for its next turn. */
let wake = () => {};

async function run(job: Job) {
  active++;
  try {
    const h = handlers[job.kind];
    if (!h) throw new Error(`Unknown job kind ${job.kind}`);
    await h(job.payload);
    await finish(job.id);
  } catch (e) {
    const dead = await persist(() => fail(job, e)); // The database itself may be what failed.
    console.error(`[worker] ${job.kind} #${job.id} attempt ${job.attempts} ${dead ? "gave up" : "will retry"}:`, (e as Error).message);
    if (dead && job.kind === "wa_change" && job.payload.workspaceId) await alertAgency(sql, job.payload.workspaceId, "An incoming message couldn't be processed").catch(() => {});
    if (dead && job.kind === "broadcast") await stopBroadcast(sql, job.payload.id, "Something went wrong while sending. Resume it to try again").catch(() => {});
    if (dead && job.kind === "media") {
      const [m] = await sql`update messages set error = 'Could not be downloaded' where id = ${job.payload.messageId} returning workspace_id, conversation_id`;
      if (m) await notify(sql, m.workspace_id, m.conversation_id);
    }
    if (dead && job.kind === "send") {
      const [m] = await sql`update messages set status = 'failed', error = ${(e as Error).message.slice(0, 500)} where id = ${job.payload.messageId} and status in ('queued','sending') returning workspace_id, conversation_id`;
      if (m) await undelivered(sql, job.payload.messageId);
      if (m) await notify(sql, m.workspace_id, m.conversation_id);
    }
  } finally {
    active--;
    wake();
  }
}
const every = (ms: number, name: string, fn: () => Promise<unknown>) => {
  const tick = async () => {
    if (stopping) return;
    try { await fn(); } catch (e) { console.error(`[worker] ${name}:`, (e as Error).message); }
    if (!stopping) setTimeout(tick, ms).unref();
  };
  void tick();
};
watchdog();
every(5_000, "heartbeat", () => sql`insert into worker_heartbeat (id, at) values (1, now()) on conflict (id) do update set at = now()`);
every(2_000, "broadcasts", startDue);
every(3_000, "reply targets", async () => { await sweepHours(); await sweepArrivals(); await sweepDesk(); });
every(600_000, "number health", checkNumbers);
every(600_000, "templates", () => watchTemplates());
every(300_000, "renewals", sweepRenewals);
every(60_000, "due today", sweepDue);
every(60_000, "morning", sweepMorning);
every(60_000, "deleted files", () => sweepFiles(sql));
every(600_000, "disk space", () => watchDisk());
every(3600_000, "backup age", watchBackup);
every(600_000, "old chats", () => eraseOld());
every(600_000, "tool servers", sweepTools);
every(600_000, "month end", closeMonths);
every(10_000, "bookings", sweepBookings);
every(5_000, "scheduled messages", sweepLater);
every(30_000, "no-reply sweep", sweepNoReply);
every(60_000, "reclaim", reclaimStale);
every(3_600_000, "cleanup", () => Promise.all([sql`delete from login_attempts where at < now() - interval '1 day'`, sql`delete from access_log where at < now() - interval '1 year'`, sql`delete from jobs where status = 'failed' and created_at < now() - interval '30 days'`,
  sql`update tool_calls set args = '{}' where at < now() - interval '90 days' and args <> '{}'`, sql`delete from resets where expires_at < now()`, sql`delete from once where at < now() - interval '2 days'`]));

for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => { stopping = true; });
process.on("unhandledRejection", (e) => console.error("[worker] unexpected:", (e as Error)?.message ?? e));
// After a crash, carry on with what was in hand instead of leaving those customers waiting.
await persist(() => reclaimOwn());
console.log(`[worker] ready, concurrency ${CONCURRENCY}`);
while (!stopping) {
  let jobs: Job[] = [];
  try { if (active < CONCURRENCY) jobs = await claim(CONCURRENCY - active); } catch (e) { console.error("[worker] claim:", (e as Error).message); await new Promise((r) => setTimeout(r, 2000)); }
  for (const j of jobs) void run(j).catch((e) => console.error(`[worker] ${j.kind} #${j.id}:`, (e as Error).message));
  if (!jobs.length) await new Promise<void>((r) => { const t = setTimeout(r, 200); wake = () => { clearTimeout(t); r(); }; });
}
while (active) await new Promise((r) => setTimeout(r, 50));
await sql.end({ timeout: 5 });
