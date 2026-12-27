import type { CSSProperties, ReactNode } from "react";
import { fillColor, onColor } from "@/lib/util";

export const brandVars = (c: string) => ({ "--brand": fillColor(c), "--on-brand": onColor(c), "--brand-edge": onColor(c) === "#ffffff" ? fillColor(c) : "#221510" }) as CSSProperties;
export function Logo({ ws, size = 36 }: { ws: { id: string; brand_name: string; logo_file: string | null }; size?: number }) {
  return ws.logo_file
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={`/api/logo/${ws.id}?v=${ws.logo_file.slice(-8)}`} alt="" width={size} height={size} className="shrink-0 rounded-lg object-contain" style={{ width: size, height: size }} />
    : <span aria-hidden className="grid shrink-0 place-items-center rounded-lg bg-brand font-bold text-onbrand" style={{ width: size, height: size, fontSize: size * 0.5 }}>{ws.brand_name[0]?.toUpperCase()}</span>;
}
export const Avatar = ({ name, size = 38 }: { name: string; size?: number }) => (
  <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-[#ead9bf] font-bold" style={{ width: size, height: size, fontSize: size * 0.4 }}>{(name.trim()[0] ?? "?").toUpperCase()}</span>
);
export function Page({ title, actions, children, intro }: { title: string; actions?: ReactNode; children: ReactNode; intro?: ReactNode }) {
  return <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8"><header className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><h1>{title}</h1>{intro && <p className="mt-1 max-w-[65ch] text-muted">{intro}</p>}</div>{actions && <div className="flex flex-wrap gap-2">{actions}</div>}</header>{children}</div>;
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="rounded-xl border border-dashed border-[#cdbb9f] px-6 py-10 text-center"><p className="font-semibold">{title}</p>{children && <div className="mx-auto mt-1 max-w-[48ch] text-muted">{children}</div>}</div>;
export const money = (v: number | string, currency: string) => new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: Number(v) % 1 ? 2 : 0 }).format(Number(v));
export const contactName = (c: { name: string; username?: string | null; wa_id?: string | null }) => c.name || (c.username ? `@${c.username}` : c.wa_id ? `+${c.wa_id}` : "Unknown");
export const OPT: Record<string, string> = { unknown: "Not asked", opted_in: "Opted in", opted_out: "Opted out" };
