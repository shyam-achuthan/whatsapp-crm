/** Plays many untidy working days at random and checks after every step that no waiting customer has been forgotten. Set CHAOS_SEED to repeat a run. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { sql } from "../src/lib/db";
import { closedWaiting, stopClock } from "../src/lib/clock";
import { processChange } from "../src/lib/inbound";
import { queueMessage } from "../src/lib/outbound";
import { handover, sweepDesk } from "../src/lib/routing";
import { applyKit } from "../src/lib/verticals";

const SEED = Number(process.env.CHAOS_SEED ?? 20261227), STEPS = Number(process.env.CHAOS_STEPS ?? 500);
let ws = "", people: string[] = [], groups: string[] = [], n = 0, state = SEED;
const rnd = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32; }, any = <T>(x: T[]) => x[Math.floor(rnd() * x.length)];
before(async () => {
  assert.match(process.env.DATABASE_URL ?? "", /test/, "only ever against a test database");
  await sql`drop schema public cascade`; await sql`create schema public`;
  for (const f of (await readdir("migrations")).sort()) await sql.unsafe(await readFile(`migrations/${f}`, "utf8"));
  const [w] = await sql`insert into workspaces (name, slug, brand_name, dial_code) values ('C', 'chaos', 'C', '91') returning id`; ws = w.id; await sql.begin((tx) => applyKit(tx, ws, "store")); await sql`update workspaces set ai_enabled = false where id = ${ws}`; await sql`delete from automations`;
  for (let i = 0; i < 6; i++) { const [u] = await sql`insert into users (email, name, password_hash) values (${`c${i}@example.com`}, ${`P${i} X`}, 'x') returning id`; people.push(u.id); await sql`insert into memberships (workspace_id, user_id, role, last_seen_at) values (${ws}, ${u.id}, ${i === 5 ? "owner" : "agent"}, now())`; }
  const [b] = await sql`insert into teams (workspace_id, name, clock) values (${ws}, 'B', 'always') returning id`, [a] = await sql`update teams set clock = 'always', overflow_team_id = ${b.id} where workspace_id = ${ws} and is_default returning id`; groups = [a.id, b.id];
  for (let i = 0; i < 5; i++) await sql`insert into team_members (team_id, workspace_id, user_id) values (${i < 3 ? a.id : b.id}, ${ws}, ${people[i]})`;
});
after(() => sql.end());
/** Moves the whole desk into the past, which is the same as time going by. */
const pass = async (mins: number) => {
  const back = sql`${mins} * interval '1 minute'`;
  await sql`update conversations set waiting_since = waiting_since - ${back}, target_at = target_at - ${back}, due_at = due_at - ${back}, warn_at = warn_at - ${back}, escalated_at = escalated_at - ${back}, last_message_at = last_message_at - ${back}, last_inbound_at = last_inbound_at - ${back}`;
  await sql`update conversation_events set at = at - ${back}`; await sql`update messages set created_at = created_at - ${back}`; await sql`update waits set answered_at = answered_at - ${back}, waiting_since = waiting_since - ${back}`; await sql`update app_state set at = at - ${back}`;
};
test(`chaos: ${STEPS} random steps, seed ${SEED}`, async () => {
  const log: string[] = []; let moves = 0;
  for (let i = 0; i < STEPS; i++) {
    const chats = await sql`select * from conversations where status = 'open'`, waiting = chats.filter((c) => c.waiting_since), dice = rnd(), who = any(people);
    if (dice < 0.28) { const from = `9198000000${10 + Math.floor(rnd() * 12)}`; log.push(`in ${from}`); await processChange({ workspaceId: ws, value: { contacts: [{ profile: { name: from }, wa_id: from }], messages: [{ from, id: `c.${++n}`, timestamp: String(Math.floor(Date.now() / 1000) - (rnd() < 0.1 ? 1200 : 0)), type: "text", text: { body: "Is it ready yet?" } }] } }); }
    else if (dice < 0.42 && waiting.length) { const v = any(waiting), by = rnd() < 0.8 && v.assignee_id ? v.assignee_id : who; log.push("reply"); await sql.begin((tx) => queueMessage(tx, { workspaceId: ws, conversationId: v.id, sender: "agent", authorId: by, ...(rnd() < 0.15 && { promise: new Date(Date.now() + 30 * 60_000) }) }, { kind: "text", body: rnd() < 0.15 ? "one moment" : "Yes, it is ready and you can collect it today" })); }
    else if (dice < 0.62) { log.push("switch"); await sql`update memberships set available = not available where user_id = ${who}`; }
    else if (dice < 0.7) { log.push("online"); await sql`update memberships set last_seen_at = ${rnd() < 0.5 ? null : new Date()} where user_id = ${who}`; }
    else if (dice < 0.75 && chats.length) { log.push("handover"); const v = any(chats); await sql.begin((tx) => handover(tx, v as any, { ...(rnd() < 0.5 ? { userId: who } : { teamId: any(groups) }), note: "", transfer: rnd() < 0.3, by: any(people) })).catch((e) => { if (e.name !== "UserError" && e.constructor.name !== "UserError") throw e; }); }
    else if (dice < 0.78 && chats.length) { log.push("close"); const v = any(chats), [w] = await sql`select * from workspaces where id = ${ws}`; await sql.begin(async (tx) => { await closedWaiting(tx, w as any, v as any, who); await tx`update conversations set status = 'closed' where id = ${v.id}`; await stopClock(tx, v.id); }); }
    else { const m = any([1, 3, 6, 15]); log.push(`+${m} min`); await pass(m); }
    const present = new Set((await sql`select user_id from memberships where available`).map((m) => m.user_id)), before = await sql`select id, target_at, assignee_id, misses from conversations where waiting_since is not null`;
    await sweepDesk();
    const after = await sql`select v.*, (select m.available from memberships m where m.user_id = v.assignee_id) as here, (select count(*)::int from memberships m where m.available and not m.user_id = any(v.missed_by) and (m.role <> 'agent' or exists (select 1 from team_members t join teams g on g.id = v.team_id where t.user_id = m.user_id and t.team_id in (g.id, g.overflow_team_id)))) as could from conversations v where v.status = 'open' and v.waiting_since is not null`;
    const tell = (v: any, why: string) => `${why}\nseed ${SEED}, step ${i}, last: ${log.slice(-12).join(", ")}\n${JSON.stringify(v)}`;
    for (const v of after) {
      assert.ok(v.due_at && v.target_at, tell(v, "a waiting customer without a clock"));
      assert.ok(v.due_at > new Date(Date.now() - 1000), tell(v, "time is up and nothing happened"));
      assert.ok(v.here || !v.could, tell(v, "someone could answer, but the chat is with a person who is away"));
      assert.ok(+v.due_at < Date.now() + 65 * 60_000, tell(v, "nobody would be asked for over an hour"));
      const b = before.find((x) => x.id === v.id); assert.ok(b && +b.target_at === +v.target_at, tell(v, "the promise to the customer moved by itself"));
      if (log.at(-1)!.startsWith("in ")) { const w = waiting.find((x) => x.id === v.id); assert.ok(!w || +w.target_at === +v.target_at, tell(v, "writing twice moved the promise")); }
      for (const m of v.misses) assert.ok(b.misses.includes(m) || present.has(m), tell(v, "someone who was away is blamed"));
      if (b.assignee_id !== v.assignee_id) moves++;
      assert.equal(new Set(v.misses).size, v.misses.length, tell(v, "counted twice"));
    }
  }
  const [w] = await sql`select count(*)::int as n, count(*) filter (where own_met is false and not answered_by = any(missed_by) and own_secs < 30)::int as unfair, count(*) filter (where own_secs > work_secs + 1)::int as longer, count(*) filter (where work_secs < 0 or own_secs < 0)::int as minus from waits`;
  assert.deepEqual([w.unfair, w.longer, w.minus], [0, 0, 0]); assert.ok(w.n > STEPS / 40 && moves > STEPS / 40, `too quiet to mean anything: ${w.n} answers, ${moves} moves`);
  console.log(`# ${w.n} answers, ${moves} moves`);
});
