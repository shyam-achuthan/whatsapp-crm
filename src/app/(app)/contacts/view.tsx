"use client";
import { Download, Merge, MessageCircle, Plus, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteContact, saveContact } from "@/app/actions/crm";
import { startChat } from "@/app/actions/inbox";
import { contactName, Empty, OPT } from "@/components/bits";
import { ContactFields, ContactForm } from "@/components/contact-fields";
import { Form, Modal, ModalButton, RunButton, useRun } from "@/components/ui";
import type { Result } from "@/lib/action";
import { Join } from "@/components/join";
import { ImportForm } from "./import";
import type { Contact } from "@/lib/types";

export type Row = Contact & { /** Other numbers this customer uses. */ also: string[] };
type A = (p: Result, f: FormData) => Promise<Result>;
export function ContactTools({ admin, save, importer }: { admin: boolean; save: A; importer: A }) {
  return <>
    {admin && <a className="btn" href="/api/contacts/export"><Download size={16} aria-hidden />Export</a>}
    {admin && <ModalButton label={<><Upload size={16} aria-hidden />Import</>} title="Import contacts">{(close) => <ImportForm action={importer} done={close} />}</ModalButton>}
    <ModalButton className="btn btn-brand" label={<><Plus size={16} aria-hidden />Add contact</>} title="Add contact">{(close) => <Form action={save} submit="Add contact" onDone={close}><ContactFields /></Form>}</ModalButton>
  </>;
}
export function ContactsTable({ rows, admin, found, paused }: { rows: Row[]; admin: boolean; /** Someone is searching or filtering. */ found?: boolean; paused?: boolean }) {
  const router = useRouter();
  const [run, busy] = useRun();
  const [edit, setEdit] = useState<Row | null>(null), [joining, setJoining] = useState<Row | null>(null);
  if (!rows.length && paused) return <Empty title="Too many searches by number">Wait 15 minutes, or search by name.</Empty>;
  if (!rows.length && found) return <Empty title="Nobody matches">Check the spelling, or clear the search.</Empty>;
  if (!rows.length) return <Empty title="No contacts to show">People who message you are added automatically. You can also add or import contacts.</Empty>;
  return (
    <div className="card overflow-x-auto p-0!"><table className="table"><thead><tr><th>Name</th><th className="hidden sm:table-cell">Phone</th><th>Tags</th><th className="hidden sm:table-cell">Consent</th><th><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{rows.map((c) => <tr key={c.id}><td><button className="link text-left" onClick={() => setEdit(c)}>{contactName(c)}</button>{c.company && <div className="hint">{c.company}</div>}<div className="hint sm:hidden">{c.wa_id ? `+${c.wa_id}` : "Hidden number"}{c.also.map((n) => <span key={n} className="block">+{n}</span>)}{c.opt_in === "opted_out" && <strong className="text-bad"> {OPT[c.opt_in]}</strong>}</div></td><td className="hidden whitespace-nowrap sm:table-cell">{c.wa_id ? `+${c.wa_id}` : <span className="text-muted">Hidden</span>}{c.also.map((n) => <span key={n} className="hint block">+{n}</span>)}</td>
        <td><span className="flex flex-wrap gap-1">{c.tags.map((t) => <span key={t} className="tag">{t}</span>)}</span></td><td className="hidden whitespace-nowrap sm:table-cell">{OPT[c.opt_in]}</td>
        <td className="py-1!"><span className="flex justify-end"><button className="icon-btn" disabled={busy} aria-label={`Chat with ${contactName(c)}`} title="Open chat" onClick={() => run(() => startChat(c.id), (r) => router.push(`/inbox?c=${r.data}`))}><MessageCircle size={18} /></button>
          </span></td></tr>)}</tbody></table>
      <Modal open={!!edit} onClose={() => setEdit(null)} title="Edit contact">{edit && <ContactForm onDone={() => setEdit(null)} c={edit}>{edit.also.length > 0 && <p className="hint">Also writes from {edit.also.map((n) => `+${n}`).join(", ")}. Each chat answers on the number they last used in it.</p>}</ContactForm>}
        {edit && admin && <section className="mt-6 border-t border-line pt-5"><h3 className="font-semibold">If this customer is on here twice</h3><p className="hint mb-3">Join the two records, so everyone sees one history.</p>
          <button type="button" className="btn" onClick={() => { setJoining(edit); setEdit(null); }}><Merge size={16} aria-hidden />Join with another record</button></section>}
        {edit && admin && <section className="mt-6 border-t border-line pt-5"><h3 className="font-semibold">If this customer asks for their data</h3><p className="hint mb-3">The download has their details, consent, chats, files, deals, payments and bookings. It includes your private notes, so read it before you send it on.</p>
          <div className="flex flex-wrap gap-2"><a className="btn" href={`/api/contacts/${edit.id}/export`}><Download size={16} aria-hidden />Download everything</a>
            <RunButton className="btn btn-danger" label="Delete this customer" confirm={`Delete ${contactName(edit)} with their chats, files, deals, payments and bookings? This can't be undone. Backups still hold them until those are removed, normally after 14 days. Systems connected by webhook are told, but you have to check they deleted their copy.${edit.opt_in === "opted_out" ? " We keep an unreadable mark of their number, so an old list can't sign them up again." : ""}`} run={async () => { const r = await deleteContact(edit.id); if (!r?.error) setEdit(null); return r; }}><Trash2 size={16} aria-hidden />Delete</RunButton></div></section>}</Modal>
      <Modal open={!!joining} onClose={() => setJoining(null)} title="Join two records">{joining && <Join key={joining.id} first={joining} done={() => setJoining(null)} />}</Modal></div>
  );
}
