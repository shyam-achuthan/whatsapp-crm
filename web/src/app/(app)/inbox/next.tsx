"use client";
import { ArrowRight, Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { nextChat } from "@/app/actions/desk";
import { setStatus } from "@/app/actions/inbox";
import { useRun } from "@/components/ui";
import { keyFor } from "@/components/keys";
export function NextChat({ from, short }: { from?: string; short?: boolean }) {
  const [run, busy] = useRun(), router = useRouter();
  return <button type="button" aria-label="Next chat" {...keyFor("next")} className="btn" disabled={busy} onClick={() => run(() => nextChat(from), (r) => r.data && router.push(`/inbox?c=${r.data}`))}>{short ? <span className="max-[22rem]:hidden">Next</span> : "Next chat"}<ArrowRight size={16} aria-hidden /></button>;
}
/** For phones, where Close sits in a menu: one tap after the last answer. */
export function CloseNext({ id, lastRead, next }: { id: string; lastRead?: string; next: boolean }) {
  const [run, busy] = useRun(), router = useRouter();
  const go = async () => {
    const r = await setStatus(id, "closed", lastRead);
    if (!next || !r || r.error) return r;
    const n = await nextChat();
    return { ok: n?.data ? "Chat closed" : "Chat closed. Nobody else is waiting for you", data: n?.data ?? "" };
  };
  return <button type="button" aria-label={next ? "Close, next" : "Close"} className="btn" disabled={busy} onClick={() => run(go, (r) => next && router.push(r.data ? `/inbox?c=${r.data}` : "/inbox"))}><Check size={16} aria-hidden /><span className="max-[22rem]:hidden">{next ? "Close, next" : "Close"}</span></button>;
}
