import Link from "@/components/link";
import { importContacts, saveContact } from "@/app/actions/crm";
import { Page } from "@/components/bits";
import { matchesNumber, cloak, record, seesContact, mayTry } from "@/lib/access";
import { can, requireCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
import { ContactsTable, ContactTools, type Row } from "./view";
export const metadata = { title: "Contacts" };

const SIZE = 50;
export default async function Contacts({ searchParams }: { searchParams: Promise<{ q?: string; tag?: string; page?: string }> }) {
  const ctx = await requireCtx(), { ws, role } = ctx;
  const p = await searchParams;
  const q = (p.q ?? "").trim().slice(0, 100), tag = p.tag ?? "", page = Math.max(1, Math.floor(Number(p.page)) || 1);
  const tries = !q || (await mayTry(ctx, q));
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const where = sql`c.workspace_id = ${ws.id} and ${seesContact(ctx)} ${q ? sql`and (name ilike ${like} or email ilike ${like} or company ilike ${like} or username ilike ${like} or ${matchesNumber(ctx, tries ? q : "")})` : sql``} ${tag ? sql`and ${tag} = any(tags)` : sql``}`;
  if (q) await record(ctx, "searched", { detail: q, within: 30 });
  const [rows, [{ n }], tags] = await Promise.all([
    sql<Row[]>`select c.*, array(select wa_id from contact_ways w where w.contact_id = c.id and wa_id is not null order by w.created_at) as also from contacts c where ${where} order by created_at desc, id limit ${SIZE} offset ${(page - 1) * SIZE}`,
    sql`select count(*)::int as n from contacts c where ${where}`,
    sql`select distinct unnest(tags) as t from contacts c where c.workspace_id = ${ws.id} and ${seesContact(ctx)} order by 1`,
  ]);
  const link = (n: number) => `/contacts?${new URLSearchParams({ ...(q && { q }), ...(tag && { tag }), page: String(n) })}`;
  return (
    <Page title="Contacts" intro={`${n.toLocaleString("en")} ${n === 1 ? "person" : "people"}${q || tag ? " found" : ""}`} actions={<ContactTools admin={can(role, "admin")} save={saveContact} importer={importContacts} />}>
      <form className="mb-4 flex flex-wrap gap-2"><input className="input sm:w-72" type="search" name="q" defaultValue={q} placeholder="Search name, phone, email" aria-label="Search contacts" />
        <select className="input min-w-0 max-sm:flex-1 sm:w-48" name="tag" defaultValue={tag} aria-label="Tag"><option value="">All tags</option>{tags.map((t) => <option key={t.t}>{t.t}</option>)}</select><button className="btn">Filter</button></form>
      <ContactsTable rows={cloak(ctx, rows)} admin={can(role, "admin")} found={!!(q || tag)} paused={!tries} />
      {n > SIZE && <nav aria-label="Pages" className="mt-4 flex items-center gap-3">{page > 1 && <Link className="btn" href={link(page - 1)}>Previous</Link>}<span>Page {page} of {Math.ceil(n / SIZE)}</span>{page * SIZE < n && <Link className="btn" href={link(page + 1)}>Next</Link>}</nav>}
    </Page>
  );
}
