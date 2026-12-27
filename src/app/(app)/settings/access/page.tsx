import Link from "@/components/link";
import { saveAccess, saveKeep } from "@/app/actions/access";
import { contactName } from "@/components/bits";
import { Form, LocalTime } from "@/components/ui";
import { requireCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
export const metadata = { title: "Access" };

const SIZE = 50, UUID = /^[0-9a-f-]{36}$/;
const KIND: Record<string, string> = { opened: "Opened a chat", denied: "Was refused a chat", searched: "Searched", exported: "Exported", imported: "Imported contacts", deleted: "Deleted", joined: "Joined two records, bringing in", signed_in: "Signed in", removed_person: "Removed a person", role: "Changed a role", changed: "Changed a contact", access: "Changed access", pay_details: "Changed how customers pay", api_key: "API key", webhook: "Changed a webhook", password_link: "Made a password link for", password: "Chose a new password", codes: "Sign-in codes", invited: "Invited", agency: "Opened the workspace as company staff" };
const LEVELS = [["group", "Their groups", "Chats in the groups they belong to, plus anyone they own or are covering."], ["own", "Their own customers", "Only customers they own or are covering, plus chats in their group that nobody has taken. Group leads still see the whole group."], ["all", "Every customer", "Anyone on the team can open any chat. Fine for a small team that shares everything."]];

export default async function P({ searchParams }: { searchParams: Promise<{ who?: string; kind?: string; contact?: string; before?: string }> }) {
  const { ws, user } = await requireCtx("admin"), p = await searchParams;
  const who = UUID.test(p.who ?? "") ? p.who! : "", contact = UUID.test(p.contact ?? "") ? p.contact! : "", kind = p.kind && p.kind in KIND ? p.kind : "", before = /^\d{1,18}$/.test(p.before ?? "") ? p.before! : "";
  const [rows, people, [one]] = await Promise.all([
    sql`select l.id, l.user_name, l.kind, l.detail, l.at, l.contact_id, c.name, c.username, c.wa_id from access_log l left join contacts c on c.id = l.contact_id where l.workspace_id = ${ws.id}
      ${who ? sql`and l.user_id = ${who}` : sql``} ${kind ? sql`and l.kind = ${kind}` : sql``} ${contact ? sql`and l.contact_id = ${contact}` : sql``} ${before ? sql`and l.id < ${before}` : sql``} order by l.id desc limit ${SIZE + 1}`,
    sql<{ id: string; name: string }[]>`select u.id, u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} order by u.name`,
    contact ? sql`select name, username, wa_id from contacts where id = ${contact} and workspace_id = ${ws.id}` : Promise.resolve([]),
  ]);
  const more = rows.length > SIZE;
  return (
    <div className="grid items-start gap-10 lg:grid-cols-[2fr_3fr]">
      <div className="flex flex-col gap-6"><section className="card"><h2 className="mb-4">What agents can see</h2><Form action={saveAccess}>
        <fieldset className="flex flex-col gap-2"><legend className="sr-only">Customers agents can see</legend>{LEVELS.map(([v, l, d]) => <label key={v} className="choice items-start! py-3 font-normal!"><input type="radio" className="mt-1.5" name="visibility" value={v} defaultChecked={ws.visibility === v} /><span><strong>{l}</strong><span className="hint block">{d}</span></span></label>)}</fieldset>
        <label className="flex items-start gap-2"><input type="checkbox" name="mask_numbers" className="mt-1.5" defaultChecked={ws.mask_numbers} /><span>Hide phone numbers from agents<span className="hint block">They see 91••••••3210 and can still chat. Admins and group leads see full numbers.</span></span></label>
        <label className="flex items-start gap-2"><input type="checkbox" name="push_details" className="mt-1.5" defaultChecked={ws.push_details} /><span>Show customer names in phone alerts<span className="hint block">When off, a locked phone only says that a customer needs them.</span></span></label>
        <label className="flex items-start gap-2"><input type="checkbox" name="admin_codes" className="mt-1.5" defaultChecked={ws.admin_codes} disabled={!user.codes && !ws.admin_codes} /><span>Admins must use sign-in codes<span className="hint block">{user.codes || ws.admin_codes ? "Until they turn them on under their name, admins can answer chats but not open settings." : <>Turn on codes for <Link className="link" href="/account#codes">your own account</Link> first, so you don&apos;t lock yourself out.</>}</span></span></label>
        <p className="hint">Only admins can export, import or delete contacts. Customers can still type a number into a chat themselves.</p></Form></section>
        <section className="card"><h2 className="mb-1">How long chats are kept</h2><p className="hint mb-4">After this, what was said and sent is deleted for good, also private notes. Contacts, deals, payments and reports stay. Backups hold it until they expire.</p>
          <Form action={saveKeep} submitClass="btn"><label className="field"><span>Delete messages older than</span><select key={ws.keep_months} className="input" name="months" defaultValue={ws.keep_months ?? ""}><option value="">Never, keep everything</option>{[3, 6, 12, 24, 36].map((m) => <option key={m} value={m}>{m} months</option>)}</select></label>
            <label className="field"><span>Type DELETE to confirm</span><input className="input" name="confirm" autoComplete="off" /><small>Not needed for keeping everything.</small></label></Form></section></div>
      <section><h2 className="mb-3">{one ? `Who opened ${contactName(one as any)}` : "Activity record"}</h2>
        <form className="mb-4 flex flex-wrap gap-2">{contact && <input type="hidden" name="contact" value={contact} />}<select className="input w-auto!" name="who" defaultValue={who} aria-label="Person"><option value="">Everyone</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <select className="input w-auto!" name="kind" defaultValue={kind} aria-label="Activity"><option value="">All activity</option>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select><button className="btn">Filter</button>{(who || kind || contact) && <Link className="btn border-transparent!" href="/settings/access">Clear</Link>}</form>
        {rows.length ? <ul className="border-b border-line">{rows.slice(0, SIZE).map((r) => <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-line py-2.5"><span className="min-w-0"><strong>{r.user_name}</strong> <span className={r.kind === "denied" ? "font-medium text-bad" : ""}>{KIND[r.kind]?.replace(/^./, (x) => (r.kind === "api_key" ? x : x.toLowerCase())) ?? r.kind}</span>{r.contact_id && !contact && <>, <Link className="link" href={`/settings/access?contact=${r.contact_id}`}>{contactName(r as any)}</Link></>}{r.detail && <span className="block break-words text-muted">{r.detail}</span>}</span><span className="hint whitespace-nowrap tabular-nums"><LocalTime at={r.at} mode="full" /></span></li>)}</ul> : <p className="border-y border-line py-8 text-center text-muted">Nothing recorded for this filter.</p>}
        {more && <Link className="btn mt-4" href={`/settings/access?${new URLSearchParams({ ...(who && { who }), ...(kind && { kind }), ...(contact && { contact }), before: rows[SIZE - 1].id })}`}>Older</Link>}
        <p className="hint mt-4">Kept for one year. Opening the same chat again within 30 minutes counts once.</p></section>
    </div>
  );
}
