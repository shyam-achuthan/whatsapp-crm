"use client";
import { useState, type ReactNode } from "react";
import { saveContact } from "@/app/actions/crm";
import { Form } from "@/components/ui";
import type { Contact } from "@/lib/types";
const KEYS = ["name", "phone", "email", "company", "tags", "lead_source", "timezone", "opt_in", "notes"];
/** A customer's details. Only what this person changed is saved, so a page left open can't undo someone else's work. It stays open after saving, and what was just saved is then the new starting point. */
export function ContactForm({ c, onDone, children }: { c: Contact; onDone?: () => void; children?: ReactNode }) {
  const [was, setWas] = useState<Record<string, string>>(() => ({ name: c.name, phone: c.wa_id ? `+${c.wa_id}` : "", email: c.email ?? "", company: c.company ?? "", tags: c.tags.join(", "), lead_source: c.lead_source ?? "", timezone: c.timezone ?? "", opt_in: c.opt_in, notes: c.notes ?? "" }));
  return <Form onDone={onDone} action={async (p, f) => {
    f.set("was", JSON.stringify(was));
    const now = Object.fromEntries(KEYS.filter((k) => f.has(k)).map((k) => [k, String(f.get(k))])), r = await saveContact(p, f);
    if (r?.ok !== undefined) setWas((w) => ({ ...w, ...now }));
    return r;
  }}><ContactFields c={c} />{children}</Form>;
}
export function ContactFields({ c }: { c?: Contact }) {
  return <>
    <input type="hidden" name="id" value={c?.id ?? ""} />
    <label className="field"><span>Name</span><input className="input" name="name" defaultValue={c?.name} maxLength={200} /></label>
    {c?.wa_id?.includes("•") ? <p><span className="font-semibold">Phone</span><span className="block text-muted">+{c.wa_id}. Your admin keeps full numbers private.</span></p> : <label className="field"><span>Phone</span><input className="input" name="phone" type="tel" defaultValue={c?.wa_id ? `+${c.wa_id}` : ""} required={!c?.wa_user_id} />{c && !c.wa_id ? <small>This customer hides their number. You can still chat with them. One you add here is for calling only, until WhatsApp confirms it.</small> : c?.wa_user_id && c.wa_id && !c.wa_proven ? <small>Typed in by your team. Used for calling, not for messages or lookups, until WhatsApp confirms it.</small> : <small>Include the country code.</small>}</label>}
    <label className="field"><span>Email</span><input className="input" name="email" type="email" defaultValue={c?.email ?? ""} /></label>
    <label className="field"><span>Company</span><input className="input" name="company" defaultValue={c?.company ?? ""} maxLength={200} /></label>
    <label className="field"><span>Tags</span><input className="input" name="tags" defaultValue={c?.tags.join(", ")} /><small>Separate with commas.</small></label>
    <label className="field"><span>Where they came from</span><input className="input" name="lead_source" defaultValue={c?.lead_source} maxLength={80} list="lead-sources" placeholder="Referral, walk-in, website" />{c?.lead_auto && <small>Filled in from the ad or post they tapped.</small>}</label><datalist id="lead-sources">{["Referral", "Walk-in", "Website", "Phone call", "Property portal", "Google"].map((s) => <option key={s} value={s} />)}</datalist>
    <label className="field"><span>Time zone</span><input className="input" name="timezone" defaultValue={c?.timezone ?? ""} list="time-zones" placeholder="Worked out from their number" /><small>Only needed if they live somewhere else.</small></label><datalist id="time-zones">{Intl.supportedValuesOf("timeZone").map((z) => <option key={z} value={z} />)}</datalist>
    <label className="field"><span>Marketing consent</span><select className="input" name="opt_in" defaultValue={c?.opt_in ?? "unknown"}><option value="unknown">Not asked</option><option value="opted_in">Opted in</option><option value="opted_out">Opted out</option></select><small>Broadcasts only reach people who opted in.</small></label>
    <label className="field"><span>Notes</span><textarea className="input" name="notes" rows={3} defaultValue={c?.notes} /></label>
  </>;
}
