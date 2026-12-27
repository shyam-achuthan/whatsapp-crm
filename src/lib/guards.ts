import type { Db } from "./db";

export interface Guard { id: string; name: string; phrases: string[]; reply: string; checks: "both" | "draft" }
export const guardsFor = (db: Db, wsId: string) => db<Guard[]>`select id, name, phrases, reply, checks from guards where workspace_id = ${wsId} order by created_at, id`;

const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
/** Matches whole words. A phrase ending in * also matches longer words, so "bleed*" covers "bleeding". */
export function touches(text: string, phrases: string[]): boolean {
  const t = ` ${norm(text)} `;
  return phrases.some((p) => { const n = norm(p); return !!n && t.includes(p.trim().endsWith("*") ? ` ${n}` : ` ${n} `); });
}
/** The first off-limits topic in a customer's message, or in something we are about to send. */
export const offLimits = (guards: Guard[], text: string, side: "asked" | "draft") => guards.find((g) => (side === "draft" || g.checks === "both") && touches(text, g.phrases)) ?? null;

export const READY: Record<string, Omit<Guard, "id">> = {
  medical: {
    name: "Medical advice", checks: "both",
    phrases: ["pain", "dard", "fever", "bukhar", "bleed*", "swelling", "swollen", "sujan", "infection", "rash", "symptom*", "diagnos*", "dose", "dosage", "tablet*", "medicine*", "medication*", "dawa", "dawai", "antibiotic*", "side effect*", "allerg*", "pregnan*", "breathless*", "chest pain", "emergency", "दर्द", "दवा", "दवाई", "बुखार", "खून", "सूजन"],
    reply: "Our clinic team will answer this personally. If it's urgent or getting worse, please call us or go to the nearest hospital now.",
  },
  promises: {
    name: "Price and result promises", checks: "draft",
    phrases: ["guarantee*", "best price", "lowest price", "final price", "special discount", "extra discount", "assured", "risk free", "full refund", "price will rise", "pakka"],
    reply: "A colleague will confirm the exact price and terms with you.",
  },
};
export const addReady = (db: Db, wsId: string, key: string) => { const g = READY[key]; return db`insert into guards (workspace_id, name, phrases, reply, checks) values (${wsId}, ${g.name}, ${g.phrases}, ${g.reply}, ${g.checks}) on conflict do nothing`; };
