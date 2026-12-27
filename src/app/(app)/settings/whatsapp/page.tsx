import { headers } from "next/headers";
import { requireCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import { practiceData } from "@/lib/golive";
import type { PhoneLine, Template } from "@/lib/types";
import { Numbers } from "./numbers";
import { Proof } from "./proof";
import { WhatsApp } from "./view";
export const metadata = { title: "WhatsApp" };
export default async function P() {
  const { ws } = await requireCtx("admin");
  const h = await headers();
  const origin = process.env.APP_URL || `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const [lines, teams, people, templates, waiting] = await Promise.all([
    sql<(PhoneLine & { team: string; owner: string | null })[]>`select n.*, t.name as team, u.name as owner from numbers n join teams t on t.id = n.team_id left join users u on u.id = n.owner_id where n.workspace_id = ${ws.id} order by n.is_default desc, n.created_at, n.label`,
    sql<{ id: string; name: string }[]>`select id, name from teams where workspace_id = ${ws.id} order by is_default desc, name`,
    sql<{ id: string; name: string }[]>`select u.id, u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} order by u.name`,
    sql<Template[]>`select * from templates where workspace_id = ${ws.id} and status = 'APPROVED' and supported order by (category = 'UTILITY') desc, name`,
    sql<{ number_id: string; n: number }[]>`select v.number_id, count(*)::int as n from conversations v join contacts c on c.id = v.contact_id where v.workspace_id = ${ws.id} and v.status = 'open' and v.waiting_since is not null and c.opt_in <> 'opted_out' group by 1`,
  ]);
  const [{ tpl, sent }] = await sql`select (select count(*)::int from templates where workspace_id = ${ws.id} and status = 'APPROVED') as tpl, (select max(created_at) from messages where workspace_id = ${ws.id} and direction = 'out' and status in ('delivered','read') and created_at > ${ws.connected_at ?? new Date()}) as sent`;
  const made = ws.wa_mode === "simulator" ? await practiceData(sql, ws.id) : null;
  return <><Numbers templates={templates} waiting={Object.fromEntries(waiting.map((w) => [w.number_id, w.n]))} lines={lines} teams={teams} people={people} cloud={ws.wa_mode === "cloud"} />{ws.wa_mode === "cloud" && <Proof lines={lines} ok={ws.hook_ok_at} bad={ws.hook_bad_n >= 3 ? ws.hook_bad_at : null} checked={ws.templates_at} templates={tpl} sent={sent} />}<WhatsApp made={made} mode={ws.wa_mode} waba={ws.wa_waba_id ?? ""} hasToken={!!ws.wa_token_enc} hasSecret={!!ws.wa_app_secret_enc} verify={ws.wa_verify_token} callback={`${origin}/api/webhooks/whatsapp`} /></>;
}
