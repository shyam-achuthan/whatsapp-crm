import { Search } from "lucide-react";
import Link from "@/components/link";
import { Empty, Page } from "@/components/bits";
import { LocalTime } from "@/components/ui";
import { requireAgency } from "@/lib/auth";
import { sql } from "@/lib/db";
import { ResetPassword } from "./view";
export const metadata = { title: "People" };
const MOST = 100;
/** Everyone with an account, in every brand. */
export default async function People({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const me = await requireAgency(), p = (await searchParams).q, q = String((Array.isArray(p) ? p[0] : p) ?? "").trim().slice(0, 100), like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const rows = await sql<{ id: string; name: string; email: string; agency: boolean; clients: string[]; seen: Date | null }[]>`select u.id, u.name, u.email, u.is_agency_admin as agency, array(select w.brand_name from memberships m join workspaces w on w.id = m.workspace_id where m.user_id = u.id order by 1) as clients, (select max(last_seen_at) from memberships where user_id = u.id) as seen
    from users u where u.name ilike ${like} or u.email ilike ${like} or exists (select 1 from memberships m join workspaces w on w.id = m.workspace_id where m.user_id = u.id and w.brand_name ilike ${like}) order by lower(u.name), u.email limit ${MOST + 1}`;
  return <Page title="People" intro="Everyone who can sign in, in every brand." actions={<Link className="btn" href="/company">All brands</Link>}>
    <form action="/company/people" className="relative mb-6 max-w-sm"><Search size={16} className="absolute top-3 left-3 text-muted" aria-hidden /><input key={q} className="input pl-9!" type="search" name="q" defaultValue={q} placeholder="Name, email or brand" aria-label="Search people" /></form>
    {!rows.length ? <Empty title={`Nobody matches “${q}”`}><Link className="link" href="/company/people">Show everyone</Link></Empty> : <section className="card overflow-x-auto p-0!"><table className="table"><thead><tr><th>Name</th><th>Brands</th><th>Last seen</th><th><span className="sr-only">Password</span></th></tr></thead><tbody>{rows.slice(0, MOST).map((u) => <tr key={u.id}>
      <td><strong className="block">{u.name}</strong><span className="hint block break-all">{u.email}</span></td><td>{u.agency && <span className="block font-medium">Company admin</span>}{u.clients.join(", ") || (!u.agency && <span className="text-muted">None</span>)}</td>
      <td className="whitespace-nowrap">{u.seen ? <LocalTime at={u.seen} /> : <span className="text-muted">Never</span>}</td><td className="py-1.5! text-right">{u.id === me.id ? <Link className="btn" href="/account">Your account</Link> : <ResetPassword id={u.id} name={u.name} clients={u.clients.length} />}</td></tr>)}</tbody></table></section>}
    {rows.length > MOST && <p className="hint mt-4">These are the first {MOST}. Search to find someone else.</p>}
  </Page>;
}
