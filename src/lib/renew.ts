import { sql } from "./db";
import { createDeal, logDeal, type DealRow } from "./deals";
import { notify } from "./events";

/** On its day a won deal opens the next one, with the same customer, value and owner, due today. */
export async function sweepRenewals() {
  const due = await sql<{ id: string }[]>`select d.id from deals d join stages s on s.id = d.stage_id join workspaces w on w.id = d.workspace_id where d.renew_on <= (now() at time zone w.timezone)::date and s.kind = 'won' and w.active limit 100`;
  for (const { id } of due) await sql.begin(async (tx) => {
    const [d] = await tx<(DealRow & { renew: string; owner: string | null })[]>`select d.*, d.renew_on::text as renew, (select user_id from memberships where workspace_id = d.workspace_id and user_id = coalesce(d.owner_id, d.won_by)) as owner from deals d where id = ${id} and renew_on is not null for update`;
    if (!d) return;
    const [first] = await tx`select id from stages where workspace_id = ${d.workspace_id} and kind = 'open' order by position limit 1`;
    if (!first) return;
    await tx`update deals set renew_on = null where id = ${d.id}`;
    const n = await createDeal(tx, { wsId: d.workspace_id, contactId: d.contact_id, stageId: first.id, title: d.title, value: Number(d.value), ownerId: d.owner });
    await tx`update deals set follow_up_on = ${d.renew}, follow_up_note = 'Time for the next one' where id = ${n.id}`;
    await tx`insert into deal_people (workspace_id, deal_id, contact_id, role) select workspace_id, ${n.id}, contact_id, role from deal_people where deal_id = ${d.id}`;
    await logDeal(tx, d, "renewed", "");
    await notify(tx, d.workspace_id);
  }).catch((e) => console.error("[renewals]", id, (e as Error).message));
}
