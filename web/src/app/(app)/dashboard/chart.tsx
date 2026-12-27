"use client";
import { useEffect, useRef, useState } from "react";
// First two slots of the validated categorical palette.
const S = [["received", "Received", "#b5803a"], ["sent", "Sent", "#0b7a5b"]] as const;
type D = { day: string; received: number; sent: number };
const label = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
function scale(max: number) { const raw = Math.max(max, 4) / 4, p = 10 ** Math.floor(Math.log10(raw)), step = Math.max(1, [1, 2, 5, 10].find((m) => m * p >= raw)! * p); return { step, top: step * 4 }; }
export function MessageChart({ days }: { days: D[] }) {
  const [on, set] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (box.current) box.current.scrollLeft = box.current.scrollWidth; }, []); // On phones, start at today.
  const { step, top } = scale(Math.max(...days.flatMap((d) => [d.received, d.sent])));
  const W = 700, H = 220, L = 44, B = 26, T = 8, h = H - B - T, slot = (W - L) / days.length, bw = Math.min(16, (slot - 12) / 2);
  const y = (v: number) => T + h - (v / top) * h;
  const bar = (x: number, v: number) => { const r = Math.min(4, bw / 2, h - y(v) + T); return `M${x},${T + h}V${y(v) + r}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}V${T + h}z`; };
  const cur = on === null ? null : days[on];
  return (
    <div>
      <div className="mb-2 flex gap-4">{S.map(([k, n, c]) => <span key={k} className="flex items-center gap-1.5"><span aria-hidden className="size-3 rounded-sm" style={{ background: c }} />{n}</span>)}</div>
      <div ref={box} className="overflow-x-auto"><div className="relative min-w-[540px]" onMouseLeave={() => set(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" role="img" aria-label="Messages received and sent per day. Use the table below for exact numbers.">
          {[0, 1, 2, 3, 4].map((i) => <g key={i}><line x1={L} x2={W} y1={y(i * step)} y2={y(i * step)} stroke="#e6dac6" /><text x={L - 8} y={y(i * step) + 4} textAnchor="end" fontSize="13" fill="#6d5d50">{(i * step).toLocaleString("en")}</text></g>)}
          {days.map((d, i) => { const x = L + i * slot + (slot - 2 * bw - 2) / 2; return <g key={d.day}>{on === i && <rect x={L + i * slot} y={T} width={slot} height={h} fill="#f3eadb" />}{S.map(([k, , c], j) => d[k] > 0 && <path key={k} d={bar(x + j * (bw + 2), d[k])} fill={c} />)}{i % 3 === 1 && <text x={L + (i + 0.5) * slot} y={H - 6} textAnchor="middle" fontSize="13" fill="#6d5d50">{label(d.day)}</text>}<rect x={L + i * slot} y={0} width={slot} height={H} fill="transparent" onMouseEnter={() => set(i)} onClick={() => set(i)} /></g>; })}
        </svg>
        {cur && <div className="pointer-events-none absolute top-0 z-10 rounded-lg border border-line bg-white px-3 py-2 shadow-md" style={on! < days.length / 2 ? { left: `${((L + (on! + 1) * slot) / W) * 100}%` } : { right: `${100 - ((L + on! * slot) / W) * 100}%` }}><strong>{label(cur.day)}</strong>{S.map(([k, n, c]) => <div key={k} className="flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden className="size-2.5 rounded-sm" style={{ background: c }} />{n} <span className="ml-auto pl-3 font-semibold tabular-nums">{cur[k]}</span></div>)}</div>}
      </div></div>
      <details className="mt-3"><summary className="font-semibold">Show as table</summary><table className="table mt-2"><thead><tr><th>Day</th><th>Received</th><th>Sent</th></tr></thead><tbody className="tabular-nums">{days.map((d) => <tr key={d.day}><td>{label(d.day)}</td><td>{d.received}</td><td>{d.sent}</td></tr>)}</tbody></table></details>
    </div>
  );
}
