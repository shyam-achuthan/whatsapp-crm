"use client";
import type { ReactNode } from "react";
import { passwordLink, setRole } from "@/app/actions/settings";
import { makeDesk } from "@/app/actions/desks";
import { removeMember } from "@/app/actions/access";
import type { Hours } from "@/lib/hours";
import { HoursForm } from "@/components/desk";
import { CreateSecret, Form, ModalButton, PickThen } from "@/components/ui";
function Manage({ hours, children, id, role, name, canOwner, self, others, deals, due, links }: { links: number; hours: string; children: ReactNode; deals: number; due: number; self: boolean; others: { id: string; name: string }[]; id: string; role: string; name: string; canOwner: boolean }) {
  const locked = role === "owner" && !canOwner;
  const row = "flex min-h-14 items-center justify-between gap-3 py-2";
  return <ul className="-my-2 divide-y divide-line"><li className={row}><span className="font-medium">Role</span><PickThen className="w-28!" label={`Role for ${name}`} value={role} disabled={locked} run={(v) => setRole(id, v)}><option value="agent">Agent</option><option value="admin">Admin</option>{(canOwner || role === "owner") && <option value="owner">Owner</option>}</PickThen></li>
    <li className={row}><span><span className="block font-medium">Working hours</span><span className="hint">{hours}</span></span>{children}</li>
    {!locked && !self && <li className={row}><span className="font-medium">Password</span><ModalButton label="New password" title={`New password for ${name}`}>{() => <CreateSecret action={passwordLink} submit="Create link" label="Password link" prefixOrigin note="Send it to them yourself. It works once, for one hour."><input type="hidden" name="user" value={id} /><p>They choose a new password with this link. Their devices are then signed out, and a PIN for shared screens has to be set again.</p></CreateSecret>}</ModalButton></li>}
    {!locked && !self && <li className={row}><span className="font-medium">Leaving the team</span><ModalButton className="btn btn-danger" label="Remove" title={`Remove ${name}`}>{(close) => <Form action={removeMember} submit={`Remove ${name.split(" ")[0]}`} onDone={close}><input type="hidden" name="user" value={id} /><p>{name} is signed out of this workspace straight away and can&apos;t open any customer again.{deals > 0 && <> They have <strong>{deals} open {deals === 1 ? "deal" : "deals"}</strong>{due > 0 && `, ${due} with a follow-up date`}.</>}</p><label className="field"><span>Who takes over their customers, numbers and open deals?</span><select className="input" name="to"><option value="">Their group: deals shared out now, customers as they write in</option>{others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {links > 0 && <fieldset className="flex flex-col gap-2"><legend className="mb-2 font-semibold">They made {links} {links === 1 ? "API key or webhook" : "API keys and webhooks"}. Anyone who has {links === 1 ? "it" : "them"} can still reach your customers.</legend><label className="choice"><input type="radio" name="links" value="delete" required />Delete. Tools that use {links === 1 ? "it" : "them"} stop</label><label className="choice"><input type="radio" name="links" value="keep" />Keep working. We know where {links === 1 ? "it is" : "they are"} used</label></fieldset>}</Form>}</ModalButton></li>}</ul>;
}
export const NewDesk = () => <ModalButton label="Set up this browser" title="Use this browser as a shared screen">{() => <Form action={makeDesk} submit="Set up and sign me out"><p>Do this on the computer your team shares. You&apos;re signed out here, and the screen asks who is working.</p>
  <label className="field"><span>Name</span><input className="input" name="name" required maxLength={60} placeholder="Reception" /></label>
  <label className="field"><span>Lock after</span><select className="input" name="mins" defaultValue="5">{[1, 2, 5, 10, 15, 30].map((m) => <option key={m} value={m}>{m} {m === 1 ? "minute" : "minutes"} without activity</option>)}</select></label></Form>}</ModalButton>;
const WorkHours = (p: Omit<Parameters<typeof HoursForm>[0], "done">) => <ModalButton label="Hours" title={`Working hours for ${p.name}`}>{(close) => <HoursForm {...p} done={close} />}</ModalButton>;
export function Person({ week, usual, says, ...p }: Omit<Parameters<typeof Manage>[0], "children" | "hours"> & { week: Hours | null; usual: Hours; says: string }) {
  return <ModalButton label="Manage" title={p.name}>{() => <Manage {...p} hours={says || "Not set. Available is switched by hand"}><WorkHours id={p.id} name={p.name} hours={week} usual={usual} others={p.others} /></Manage>}</ModalButton>;
}
