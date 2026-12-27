"use client";
import { useRef, useState } from "react";
import { Form, useToast } from "@/components/ui";
import type { Result } from "@/lib/action";
import type { ImportCheck } from "@/lib/import";

type Check = ImportCheck;
const n = (x: number, one: string, many: string) => `${x.toLocaleString("en")} ${x === 1 ? one : many}`;
/** Reads the file first and says what will happen. Nothing is saved until the second button. */
export function ImportForm({ action, done }: { action: (p: Result, f: FormData) => Promise<Result>; done: () => void }) {
  const [c, set] = useState<Check | null>(null), [busy, setBusy] = useState(false), file = useRef<HTMLInputElement>(null), toast = useToast();
  async function look() {
    const x = file.current?.files?.[0];
    if (!x) return set(null);
    set(null); setBusy(true);
    const f = new FormData(); f.set("file", x); f.set("check", "1");
    const r = await action(null, f).catch(() => ({ error: "The file couldn't be read." }) as Result);
    setBusy(false);
    if (r?.error) { toast(r.error, true); if (file.current) file.current.value = ""; } else set((r as any)?.data ?? null);
  }
  const total = c ? c.fresh + c.known : 0;
  return <Form action={action} submit={total ? `Import ${n(total, "contact", "contacts")}` : ""} onDone={done}>
    <p className="text-muted">Use a CSV file with a header row. <strong>phone</strong> is required. You can also have name, email, company, tags, source and opt_in (yes or no).</p>
    <details className="border-y border-line py-3"><summary className="font-medium">Moving from another CRM?</summary><div className="hint mt-2 flex flex-col gap-2"><p><strong>deal, stage, value</strong> bring open deals across. Add <strong>won_on</strong> for past sales. They keep their own date, so this month&apos;s results stay honest, and nobody is alerted.</p><p><strong>owner_email</strong> says whose customer it is. Their first message here goes to that person.</p><p><strong>opt_in_date, opt_in_source</strong> keep your original proof of consent.</p><p>Write dates like 2026-03-31. You can import the same file again without doubling anything.</p></div></details>
    <label className="field"><span>CSV file</span><input ref={file} className="input" type="file" name="file" accept=".csv,text/csv" required onChange={() => void look()} /></label>
    <div aria-live="polite">{busy && <p className="text-muted">Reading the file…</p>}
      {c && <dl className="divide-y divide-line border-y border-line tabular-nums">{([[c.fresh, "New contacts", ""], [c.known, "Already here, will be updated", ""], [c.out, "Opted out before", "They stay opted out."], [c.no, "Marked no in the file", "They will be opted out."], [c.twice, "Repeated in the file", "Counted once."], [c.bad, "Can't be used", c.cut ? `${n(c.cut, "number was", "numbers were")} shortened by a spreadsheet, like 9.19877E+11. Format the phone column as text, then export the file again.` : `Row ${c.wrong.map((w) => `${w.row} (${w.value.slice(0, 24)})`).join(", ")}${c.bad > c.wrong.length ? " and more" : ""}`],
      [c.deals, "Deals", c.won ? `${c.won.toLocaleString("en")} already won, on their own dates.` : ""], [c.dealsBad, "Deals that can't be used", `${c.dealsWrong.map((w) => `Row ${w.row}: ${w.value}`).join(". ")}${c.dealsBad > c.dealsWrong.length ? " and more" : ""}. Their contacts are still imported.`], [c.strangers.length, "Owners who aren't in the team", `${c.strangers.join(", ")}. Invite them first, or their customers have no owner.`], [c.undated, "Consent dates that can't be read", "Today's date is used instead."]] as const).filter(([x], i) => x > 0 || !i).map(([x, l, d]) => <div key={l} className="grid grid-cols-[1fr_auto] gap-x-4 py-2"><dt className={l.includes("can't") || l === "Can't be used" || l.startsWith("Owners who") ? "font-medium text-bad" : ""}>{l}{d && <span className="hint block font-normal">{d}</span>}</dt><dd className="font-semibold">{x.toLocaleString("en")}</dd></div>)}</dl>}</div>
    {total > 0 && <label className="flex items-start gap-2"><input type="checkbox" name="opted_in" className="mt-1 shrink-0" /><span>{c!.consent ? "Everyone marked yes in this file" : "Everyone in this file"} agreed to receive marketing on WhatsApp<span className="hint block">Your name and the file name are kept as proof, with the date from the file or today&apos;s.</span></span></label>}
  </Form>;
}
