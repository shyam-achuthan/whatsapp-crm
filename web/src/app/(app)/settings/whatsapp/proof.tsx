import { Check, CircleDashed, TriangleAlert } from "lucide-react";
import { LocalTime } from "@/components/ui";
import type { PhoneLine } from "@/lib/types";

/** What has really been seen working, not what should work. */
export function Proof({ lines, ok, bad, checked, templates, sent }: { lines: PhoneLine[]; ok: Date | null; bad: Date | null; checked: Date | null; templates: number; sent: Date | null }) {
  const live = lines.filter((n) => n.active && n.phone_number_id), off = live.filter((n) => n.health === "down");
  const rows: ["good" | "todo" | "bad", string, React.ReactNode][] = [
    off.length ? ["bad", off.length === live.length ? "No number can send" : `${off.length} of ${live.length} numbers can't send`, off.map((n) => n.label).join(", ")] : ["good", live.length === 1 ? "Your number can send" : `All ${live.length} numbers can send`, "Checked with Meta every 10 minutes"],
    bad ? ["bad", "Customer messages are being refused", <>Last one <LocalTime at={bad} />. The app secret below doesn&apos;t match the one in Meta. Copy it again from App settings, Basic.</>]
      : ok ? ["good", "Customer messages arrive", <>Last signal from Meta <LocalTime at={ok} /></>] : ["todo", "Nothing has arrived from Meta yet", "Send a WhatsApp message to your number. If it doesn't show up here within a minute, check the webhook setup below."],
    sent ? ["good", "Replies are delivered", <>Last one <LocalTime at={sent} /></>] : ["todo", "No reply has been delivered yet", "Answer that message from the inbox."],
    templates ? ["good", `${templates} ${templates === 1 ? "template" : "templates"} approved`, checked ? <>Checked <LocalTime at={checked} />. We tell you when Meta changes one.</> : ""] : ["todo", "No approved template yet", "You need one to write to customers after 24 hours. We tell you as soon as Meta approves it."],
  ];
  return <section className="card mb-6"><h2 className="mb-2">Is it working?</h2><ul className="grid gap-x-10 md:grid-cols-2">{rows.map(([state, title, note]) => <li key={title} className="flex gap-3 border-t border-line py-3">
    {state === "good" ? <Check size={18} className="mt-0.5 shrink-0 text-good" aria-label="Working" /> : state === "bad" ? <TriangleAlert size={18} className="mt-0.5 shrink-0 text-bad" aria-label="Problem" /> : <CircleDashed size={18} className="mt-0.5 shrink-0 text-muted" aria-label="Not yet" />}
    <div><p className={`font-medium ${state === "bad" ? "text-bad" : ""}`}>{title}</p><p className="hint">{note}</p></div></li>)}</ul></section>;
}
