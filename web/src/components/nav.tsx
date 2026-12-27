"use client";
import { type LucideIcon, CalendarCheck, Bot, Building2, ChartNoAxesColumn, Inbox, KanbanSquare, LogOut, Timer, Trophy, Megaphone, Menu, Settings, UserRound, Users, Workflow, X } from "lucide-react";
import Link from "@/components/link";
import { clearDrafts } from "@/components/drafts";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { logout, openWorkspace } from "@/app/actions/auth";
import { Availability } from "@/components/desk";
import { PickThen } from "@/components/ui";
import { Help } from "@/components/help";

export function Nav({ brand, waiting, admin, lead, agency, workspaces, current, user, available, leave, hidden, desk }: { leave: Date | null; hidden: string[]; desk: boolean; available: boolean | null; brand: ReactNode; waiting: number; admin: boolean; lead: boolean; agency: boolean; workspaces: { id: string; brand_name: string }[]; current: string; user: string }) {
  const path = usePathname();
  const [open, set] = useState(false);
  useEffect(() => set(false), [path]);
  // The phone menu covers the page, so the keyboard and screen readers stay in the menu.
  useEffect(() => {
    const page = document.getElementById("page"), wide = matchMedia("(width >= 48rem)"); if (!open || !page) return;
    const shut = () => wide.matches && set(false), esc = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("dialog[open]") && set(false);
    page.inert = true; wide.addEventListener("change", shut); addEventListener("keydown", esc);
    return () => { page.inert = false; wide.removeEventListener("change", shut); removeEventListener("keydown", esc); };
  }, [open]);
  const items = ([
    ["/dashboard", "Dashboard", ChartNoAxesColumn], ["/inbox", "Inbox", Inbox], ["/contacts", "Contacts", Users], ["/pipeline", "Pipeline", KanbanSquare], ["/bookings", "Bookings", CalendarCheck], ["/leaderboard", "Leaderboard", Trophy],
    ...(admin || lead ? ([["/performance", "Team results", Timer]] as const) : []),
    ...(admin ? ([["/broadcasts", "Broadcasts", Megaphone], ["/automation", "Automation", Workflow], ["/ai", "AI replies", Bot], ["/settings", "Settings", Settings]] as const) : []),
    ...(agency ? ([["/company", "Brands", Building2]] as const) : []),
  ] as [string, string, LucideIcon][]).filter(([h]) => !hidden.includes(h.slice(1)));
  return (
    <>
      <a href="#page" className="btn btn-brand fixed top-2 left-2 z-50 not-focus:sr-only">Skip to the page</a>
      <div className="topbar flex items-center justify-between border-b border-line bg-sand px-3 py-2 md:hidden print:hidden">{brand}</div>
      {/* Within reach of a thumb. The full menu is the last button. */}
      <nav aria-label="Quick" className="thumbs fixed inset-x-0 bottom-0 z-30 grid h-[var(--bar)] auto-cols-fr grid-flow-col border-t border-line bg-card md:hidden print:hidden">{items.filter(([h]) => ["/dashboard", "/inbox", "/pipeline", "/bookings"].includes(h)).map(([href, label, Icon]) => { const on = !open && path.startsWith(href); return <Link key={href} href={href} aria-current={on ? "page" : undefined} className={`flex flex-col items-center justify-center gap-0.5 text-[.75rem] ${on ? "font-semibold text-ink" : "font-medium text-muted"}`}><span className={`relative rounded-full px-4 py-0.5 transition-colors ${on ? "bg-sand" : ""}`}><Icon size={20} aria-hidden />{href === "/inbox" && waiting > 0 && <span className="absolute -top-0.5 right-1 min-w-4 rounded-full bg-brand px-1 text-center text-[.65rem] leading-4 font-bold text-onbrand">{waiting > 99 ? "99+" : waiting}<span className="sr-only"> waiting</span></span>}</span>{label}</Link>; })}
        <button type="button" aria-expanded={open} onClick={() => set(!open)} className={`flex flex-col items-center justify-center gap-0.5 text-[.75rem] ${open ? "font-semibold" : "font-medium text-muted"}`}><span className={`rounded-full px-4 py-0.5 ${open ? "bg-sand" : ""}`}>{open ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}</span>{open ? "Close" : "Menu"}</button></nav>
      <nav aria-label="Main" className={`${open ? "flex" : "hidden"} fixed inset-x-0 top-14 bottom-[var(--bar)] z-30 w-full flex-col gap-1 overflow-y-auto bg-sand p-3 md:sticky md:top-0 md:flex md:h-dvh md:w-56 md:shrink-0 md:border-r md:border-line`}>
        <div className="mb-4 hidden px-1 pt-1 md:block">{brand}</div>
        {items.map(([href, label, Icon]) => {
          const on = path.startsWith(href);
          return <Link key={href} href={href} aria-current={on ? "page" : undefined} className={`flex min-h-10 items-center gap-3 rounded-lg px-3 font-medium transition-colors ${on ? "bg-card font-semibold shadow-xs" : "hover:bg-[#eadfcb]"}`}><Icon size={18} aria-hidden />{label}
            {href === "/inbox" && waiting > 0 && <span className="ml-auto rounded-full bg-brand px-2 text-sm font-bold text-onbrand" title="Chats waiting for you">{waiting}</span>}</Link>;
        })}
        <div className="mt-auto flex flex-col gap-1 pt-4">
          {workspaces.length > 1 && <div className="mb-2 px-1"><p className="mb-1.5 font-medium">Workspace</p><PickThen label="Workspace" className="min-w-0" value={current} submit="Open" onPick={(v) => void openWorkspace(v)}>{workspaces.map((w) => <option key={w.id} value={w.id}>{w.brand_name}</option>)}</PickThen></div>}
          {available !== null && <div className="px-3"><Availability on={available} leave={leave} /></div>}
          <Help />
          <Link href="/account" className="flex min-h-10 items-center gap-3 rounded-lg px-3 hover:bg-[#eadfcb]"><UserRound size={18} aria-hidden /><span className="truncate">{user}</span></Link>
          <form action={logout} onSubmit={() => clearDrafts()}><button className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 hover:bg-[#eadfcb]"><LogOut size={18} aria-hidden />{desk ? "Switch person" : "Sign out"}</button></form>
        </div>
      </nav>
    </>
  );
}
export function Tabs({ items }: { items: [string, string][] }) {
  const path = usePathname(), bar = useRef<HTMLElement>(null);
  // On a phone the open tab can be off to the side. Only the bar moves, never the page.
  useEffect(() => { const b = bar.current, on = b?.querySelector<HTMLElement>("[aria-current=page]"); if (b && on) b.scrollLeft = on.offsetLeft - b.offsetLeft - (b.clientWidth - on.offsetWidth) / 2; }, [path]);
  return <nav ref={bar} aria-label="Settings" className="mb-6 flex gap-1 overflow-x-auto border-b border-line">{items.map(([h, l]) => <Link key={h} href={h} aria-current={path === h ? "page" : undefined} className={`-mb-px border-b-2 px-3 py-2.5 whitespace-nowrap ${path === h ? "border-brand font-semibold" : "border-transparent text-muted hover:text-ink"}`}>{l}</Link>)}</nav>;
}
