import Link from "@/components/link";
import { Empty, Page } from "@/components/bits";
import { requireModule } from "@/lib/auth";
import type { Audience } from "@/lib/broadcasts";
import { sql } from "@/lib/db";
import type { Template } from "@/lib/types";
import { NewBroadcast } from "../view";
export const metadata = { title: "New broadcast" };
export default async function New() {
  const { ws } = await requireModule("broadcasts", "admin");
  const templates = await sql<Template[]>`select * from templates where workspace_id = ${ws.id} and status = 'APPROVED' and (supported or header is not null) order by name`;
  const tags = await sql<{ t: string; n: number }[]>`select t, count(*)::int as n from contacts, unnest(tags) t where workspace_id = ${ws.id} and opt_in = 'opted_in' group by t order by t`;
  const numbers = await sql<{ id: string; label: string }[]>`select id, label from numbers where workspace_id = ${ws.id} and active order by is_default desc, label`;
  const sources = await sql<{ s: string }[]>`select lead_source as s from contacts where workspace_id = ${ws.id} and lead_source <> '' group by 1 order by count(*) desc limit 50`, saved = await sql<{ id: string; name: string; filter: Audience }[]>`select id, name, filter from segments where workspace_id = ${ws.id} order by name`;
  return <Page title="New broadcast">{templates.length ? <NewBroadcast templates={templates} tags={tags} numbers={numbers} sources={sources.map((x) => x.s)} saved={[...saved]} /> : <Empty title="You need an approved template first">WhatsApp requires one for bulk messages. <Link className="link" href="/settings/templates">Go to templates</Link></Empty>}</Page>;
}
