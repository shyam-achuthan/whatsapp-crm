"use client";
import { deleteClient } from "@/app/actions/agency";
import { Form, ModalButton } from "@/components/ui";
export function CloseClient({ id, name }: { id: string; name: string }) {
  return <ModalButton className="btn btn-danger" title={`Delete ${name}`} label="Delete brand">{() => <Form action={deleteClient} submit="Delete for good" submitClass="btn btn-danger">
    <input type="hidden" name="id" value={id} /><p>This removes their contacts, chats, files, deals and settings, and anyone on their team who isn&apos;t with another brand. It can&apos;t be undone. Copies stay in your server backups until those are replaced.</p><p>Export everything first if they may want it.</p>
    <label className="field"><span>Type <strong>{name}</strong> to confirm</span><input className="input" name="name" required autoComplete="off" /></label></Form>}</ModalButton>;
}
