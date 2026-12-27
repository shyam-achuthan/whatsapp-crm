"use client";
import { CircleHelp } from "lucide-react";
import { KEYS, KeysSwitch } from "@/components/keys";
import { ModalButton } from "@/components/ui";
const HELP: [string, string][] = [
  ["Answer a customer", "Open Inbox and press Next chat. It brings the customer who has waited longest for you."],
  ["Use a saved answer", "Type / in the message box, then the first letters of its name. Enter fills it in, and you can change it before you send."],
  ["You don't know the answer yet", "Press More time and say when you'll answer. The clock then runs to that time."],
  ["Ask a colleague", "Hand over, with a note. The customer still sees the same number. For a word to your team only, use Note."],
  ["It says only a template can be sent", "WhatsApp allows free messages for 24 hours after the customer last wrote. After that, send a template."],
  ["You sent something wrong", "A sent message can't be taken back. Write again at once with the right answer."],
  ["You're done for now", "Turn Available off for a break. At the end of the day, press Finish shift on your dashboard to hand over who is waiting."],
];
export const Help = () => <ModalButton className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-left hover:bg-[#eadfcb]" label={<><CircleHelp size={18} aria-hidden />Help</>} title="How to">{() => <><dl className="divide-y divide-line">{HELP.map(([q, a]) => <div key={q} className="py-3 first:pt-0 last:pb-0"><dt className="font-semibold">{q}</dt><dd className="mt-0.5 text-muted">{a}</dd></div>)}</dl><section className="mt-5 hidden border-t border-line pt-5 md:block"><h3 className="mb-2 font-semibold">Keyboard shortcuts in the inbox</h3><p className="hint mb-3">Hold Alt, or Option on a Mac, and press the letter. They work while you type.</p><KeysSwitch /><dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2">{Object.values(KEYS).map(([k, what]) => <div key={k} className="contents"><dt><kbd className="kbd">Alt {k}</kbd></dt><dd>{what}</dd></div>)}</dl></section></>}</ModalButton>;
