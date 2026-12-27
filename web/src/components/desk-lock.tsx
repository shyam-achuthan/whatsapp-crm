"use client";
import { useEffect, useState } from "react";
const KEY = "desk-active";
/** Locks a shared screen after a quiet spell. Every tab counts, and the server ends the session on its own if this page can't. */
export function DeskLock({ mins }: { mins: number }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    let told = Date.now(), gone = false;
    localStorage.setItem(KEY, String(Date.now()));
    const active = () => {
      const now = Date.now();
      if (now - Number(localStorage.getItem(KEY)) > 1000) localStorage.setItem(KEY, String(now));
      if (now - told > 30_000) { told = now; void fetch("/api/desk", { method: "POST" }).then((r) => { if (r.status === 401) lock(); }).catch(() => {}); }
    };
    const lock = () => { if (gone) return; gone = true; void fetch("/api/desk", { method: "DELETE", keepalive: true }).catch(() => {}).finally(() => location.replace("/desk")); };
    const tick = () => { const s = Math.ceil((Number(localStorage.getItem(KEY)) + mins * 60_000 - Date.now()) / 1000); if (s <= 0) lock(); setLeft(s <= 30 ? Math.max(s, 0) : null); };
    const t = setInterval(tick, 1000), on = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
    on.forEach((e) => addEventListener(e, active, { passive: true }));
    // Coming back from sleep, or with the Back button, must not show the last person's screen.
    const back = (e: PageTransitionEvent) => { if (e.persisted) location.reload(); };
    addEventListener("pageshow", back); document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); on.forEach((e) => removeEventListener(e, active)); removeEventListener("pageshow", back); document.removeEventListener("visibilitychange", tick); };
  }, [mins]);
  return <><p role="status" className="sr-only">{left !== null && "This screen locks in 30 seconds. Press any key to stay."}</p>
    {left !== null && <div className="fixed inset-x-0 top-0 z-50 flex items-center justify-center gap-4 bg-ink px-4 py-2 font-semibold text-white"><span aria-hidden className="tabular-nums">Locking in {left} seconds</span><button type="button" className="btn text-ink" onClick={() => { localStorage.setItem(KEY, String(Date.now())); setLeft(null); }}>Stay</button></div>}</>;
}
