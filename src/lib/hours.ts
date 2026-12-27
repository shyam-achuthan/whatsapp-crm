/** Seven entries from Sunday, each null or [start, end] in minutes after midnight. */
export type Hours = ([number, number] | null)[];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], WEEK = [1, 2, 3, 4, 5, 6, 0];
export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export const toMins = (t: string) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);
/** "Mon to Fri 09:00 to 18:00, Sat 10:00 to 14:00" */
export function sayHours(h: Hours | null): string {
  if (!h) return "";
  const runs: { from: number; to: number; at: string }[] = [];
  for (const [i, d] of WEEK.entries()) { const x = h[d]; if (!x) continue; const at = `${hhmm(x[0])} to ${hhmm(x[1])}`, last = runs.at(-1); if (last && last.at === at && last.to === i - 1) last.to = i; else runs.push({ from: i, to: i, at }); }
  return runs.map((r) => `${DAYS[WEEK[r.from]]}${r.to > r.from ? `${r.to === r.from + 1 ? " and" : " to"} ${DAYS[WEEK[r.to]]}` : ""} ${r.at}`).join(", ");
}
