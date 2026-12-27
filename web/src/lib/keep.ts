import { sql, type Db } from "./db";

/** Messages with words or files in them from before this many months. */
export const olderThan = async (db: Db, wsId: string, months: number) => (await db`select count(*)::int as n from messages where workspace_id = ${wsId} and created_at < now() - ${months} * interval '1 month' and kind <> 'erased'`)[0].n as number;

/**
 * Deletes what was said and sent in old messages, for brands who chose a limit. The rows stay without their content,
 * so reply times, reports and broadcast figures don't change. Files go with the next file sweep.
 */
export async function eraseOld(size = 2000, rounds = 25) {
  // One brand's trouble must not stop the others.
  for (const w of await sql<{ id: string }[]>`select id from workspaces where keep_months is not null`) await eraseFor(w, size, rounds).catch((e) => console.error(`[worker] old chats of ${w.id}:`, (e as Error).message));
}
async function eraseFor(w: { id: string }, size: number, rounds: number) {
  for (let i = 0; i < rounds; i++) {
    const more = await sql.begin(async (tx) => {
      // Read again under a lock, so a limit someone just lifted is respected at once.
      const [k] = await tx`select keep_months from workspaces where id = ${w.id} and keep_months is not null for update`;
      if (!k) return false;
      const cut = tx`now() - ${k.keep_months} * interval '1 month'`;
      const [{ n }] = await tx`with old as materialized (select id, created_at, media_file from messages where workspace_id = ${w.id} and created_at < ${cut} and created_at >= coalesce((select erased_to from workspaces where id = ${w.id}), '-infinity') and kind <> 'erased' and status not in ('queued','sending') order by created_at limit ${size}),
        f as (insert into dead_files (name) select distinct media_file from old where media_file is not null on conflict do nothing),
        m as (update messages set kind = 'erased', body = '', transcript = null, payload = null, media_file = null, media_mime = null, media_name = null, error = null where id in (select id from old)),
        w as (update workspaces set erased_to = least(case when (select count(*) from old) = ${size} then (select max(created_at) from old) else ${cut} end,
          -- Anything still on its way is looked at again next time.
          (select min(created_at) from messages where workspace_id = ${w.id} and created_at < ${cut} and status in ('queued','sending'))) where id = ${w.id})
        select count(*)::int as n from old`;
      if (n < size) {
        await tx`update conversations set preview = '' where workspace_id = ${w.id} and last_message_at < ${cut} and preview <> ''`;
        await tx`update conversations set handoff_reason = null where workspace_id = ${w.id} and last_message_at < ${cut} and handoff_reason is not null and not needs_human`;
        // What people wrote when passing a chat on.
        await tx`update conversation_events set note = '' where workspace_id = ${w.id} and at < ${cut} and kind in ('transfer','handover') and note <> ''`;
        // Scheduled messages hold their own copy, and their file would otherwise keep the sent one from being removed.
        await tx`with old as materialized (select id, file from later_messages where workspace_id = ${w.id} and created_at < ${cut} and send_at < ${cut} and status <> 'waiting' and (body <> '' or variables <> '[]' or file is not null)),
          f as (insert into dead_files (name) select distinct file from old where file is not null on conflict do nothing)
          update later_messages set body = '', variables = '[]', file = null, file_name = null, file_mime = null where id in (select id from old)`;
        await tx`update ai_runs set reason = null where workspace_id = ${w.id} and created_at < ${cut} and reason is not null`;
      }
      return n === size;
    });
    if (!more) break;
  }
}
