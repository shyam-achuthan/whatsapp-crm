"use client";
import { Merge } from "lucide-react";
import { useEffect, useState } from "react";
import { checkJoin, joinContacts } from "@/app/actions/crm";
import { contactName } from "@/components/bits";
import { ContactPicker, type Hit } from "@/components/contact-picker";
import { useRun } from "@/components/ui";
import type { MergePlan } from "@/lib/merge";

const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Pick the other record, see what moves, then decide whose name and details stay. */
export function Join({ first, done }: { first: Hit; done: (chat: string | null) => void }) {
  const [other, setOther] = useState<Hit | null>(null), [keepFirst, setKeepFirst] = useState(true), [plan, setPlan] = useState<MergePlan | null>(null), [run, busy] = useRun();
  const keep = keepFirst ? first : other, gone = keepFirst ? other : first, a = keep?.id, b = gone?.id;
  useEffect(() => { let on = true; setPlan(null); if (a && b) void checkJoin(a, b).then((r) => on && setPlan(r?.data ?? null)); return () => { on = false; }; }, [a, b]);
  if (!other) return <ContactPicker label={`Who is the same person as ${contactName(first)}?`} start={first.name.split(" ")[0]} except={first.id} onPick={setOther} />;
  const moves = plan && [plan.chats && some(plan.chats, "chat"), plan.deals && some(plan.deals, "deal"), plan.bookings && some(plan.bookings, "booking")].filter(Boolean) as string[];
  return <div className="flex flex-col gap-5">
    <fieldset><legend className="mb-2 font-semibold">Whose name and details do you keep?</legend><div className="divide-y divide-line rounded-lg border border-line">{([[first, true], [other, false]] as const).map(([c, v]) => <label key={c.id} className={`flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 transition-colors ${keepFirst === v ? "bg-sand" : "hover:bg-sand/60"}`}><input type="radio" name="keep" checked={keepFirst === v} onChange={() => setKeepFirst(v)} /><span className="min-w-0"><strong className="block truncate">{contactName(c)}</strong><span className="hint tabular-nums">{c.wa_id ? `+${c.wa_id}` : c.username ? `@${c.username}` : "Hidden number"}</span></span></label>)}</div>
      <p className="hint mt-2">Anything missing there is filled in from the other one. Tags and notes are kept from both.</p></fieldset>
    <ul className="flex min-h-24 list-disc flex-col gap-1.5 pl-5" aria-live="polite">{!plan ? <li className="list-none text-muted">Checking…</li> : <>
      <li>{moves!.length ? `${moves!.join(", ")} move${moves!.length === 1 && [plan.chats, plan.deals, plan.bookings].includes(1) ? "s" : ""} to ${contactName(keep!)}.` : "The other record has no chats, deals or bookings."}</li>
      {plan.together > 0 && <li>{plan.together === 1 ? "Both wrote to the same number of yours, so those two chats become one." : `${plan.together} pairs of chats on the same number of yours become one each.`}</li>}
      {plan.numbers && <li>Both phone numbers are kept. Replies go to the one they last wrote from.</li>}
      {plan.bothOpen && <li>Both have an open deal. Both deals stay, so close one if they&apos;re about the same sale.</li>}
      {plan.optOut && <li>One of them sent STOP. That now counts for both numbers.</li>}</>}</ul>
    <p className="font-medium">Records can&apos;t be separated again.</p>
    <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn" onClick={() => setOther(null)}>Choose someone else</button><button type="button" className="btn btn-brand" disabled={busy || !plan} onClick={() => run(() => joinContacts(a!, b!), (r) => done(r.data ?? null))}><Merge size={16} aria-hidden />Join them</button></div>
  </div>;
}
