import { Check, TriangleAlert } from "lucide-react";
import { TIER, type Tier } from "@/lib/models";
/** Five steps read faster than a number, and the number stays beside them for anyone who wants it. */
export function Meter({ score, tier, wide }: { score: number; tier: Tier; wide?: boolean }) {
  const full = Math.max(1, Math.min(5, Math.round((score - 20) / 9)));
  return <span className={`flex items-center gap-2 ${wide ? "w-full" : ""}`} role="img" aria-label={`Scores ${score} out of 100`}>
    <span className={`flex gap-1 ${wide ? "flex-1" : ""}`}>{[1, 2, 3, 4, 5].map((n) => <span key={n} className={`h-1.5 rounded-full transition-colors duration-200 ${wide ? "flex-1" : "w-5"} ${n > full ? "bg-line" : tier === "lighter" ? "bg-[#b7791f]" : "bg-brand"}`} />)}</span>
    <span className="font-semibold tabular-nums">{score}</span></span>;
}
export const TierTag = ({ tier }: { tier: Tier }) => <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap ${tier === "lighter" ? "bg-[#fff5d6] text-[#7a4b00] ring-1 ring-[#d8b45f]" : "bg-sand text-ink ring-1 ring-line"}`}>{tier === "lighter" ? <TriangleAlert size={13} aria-hidden /> : tier === "best" ? <Check size={13} aria-hidden /> : null}{TIER[tier]}</span>;
/** What a lighter model means for customers, in plain words. */
export function Lighter({ name, top, short, children }: { name: string; top: string; short?: boolean; children?: React.ReactNode }) {
  return <div className="rounded-xl border border-[#d8b45f] bg-[#fff5d6] px-4 py-3.5 text-[#4a3410]">
    <p className="flex items-start gap-2 font-semibold"><TriangleAlert size={18} aria-hidden className="mt-0.5 shrink-0 text-[#9a5b00]" />{name} costs less, but makes more mistakes</p>
    {short ? <p className="mt-1.5">Check its answers below more often. {top} is more accurate.</p> : <ul className="mt-2 flex list-disc flex-col gap-1 pl-6"><li>It is more likely to misread long, mixed-language or unclear messages.</li><li>It is more likely to use the wrong look-up, or miss a detail in the result.</li><li>It is more likely to give a wrong answer, or miss an instruction or off-limits topic.</li></ul>}
    {children}
  </div>;
}
