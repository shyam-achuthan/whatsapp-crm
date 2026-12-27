"use client";
import { X } from "lucide-react";
import { unstable_isUnrecognizedActionError, useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { createContext, startTransition, useActionState, useContext, useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import type { Result } from "@/lib/action";

const Toast = createContext<(m: string, bad?: boolean) => void>(() => {});
export const useToast = () => useContext(Toast);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, set] = useState<{ m: string; bad?: boolean; k: number } | null>(null);
  useEffect(() => { if (!t) return; const id = setTimeout(() => set(null), t.bad ? 7000 : 3500); return () => clearTimeout(id); }, [t]);
  // An open dialog hides everything behind it, from screen readers too, so a problem is shown inside it.
  const [inside, setInside] = useState<Element | null>(null), top = () => [...document.querySelectorAll("dialog[open]")].at(-1) ?? null;
  // Good news usually closes the dialog it came from, so that gets a moment to happen first. If one closes later, the message moves out of it.
  const show = (m: string, bad?: boolean) => { if (!m) return; const go = () => { setInside(top()); set({ m, bad, k: Date.now() }); }; if (bad) go(); else setTimeout(go, 150); };
  useEffect(() => { if (!t || !inside) return; const id = setInterval(() => setInside(top()), 200); return () => clearInterval(id); }, [t, inside]);
  return (
    <Toast value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--bar,0px)+1.25rem)] z-50 flex justify-center px-4">
        {t && !inside && <div key={t.k} className={`toast pointer-events-auto rounded-lg px-4 py-2.5 font-semibold text-white shadow-lg ${t.bad ? "bg-bad" : "bg-ink"}`}>{t.m}</div>}
      </div>
      {t && inside && createPortal(<p key={t.k} role={t.bad ? "alert" : "status"} className={`toast sticky bottom-0 px-5 py-3 font-semibold text-white ${t.bad ? "bg-bad" : "bg-ink"}`}>{t.m}</p>, inside)}
    </Toast>
  );
}

/** What to say when the server never answered. Redirects and server faults go on to Next.js. */
function lost(e: unknown): Result {
  if (unstable_isUnrecognizedActionError(e)) return { error: "The app was just updated. Copy anything you typed, then reload the page." };
  if (e && typeof e === "object" && "digest" in e) throw e;
  return { error: "No answer from the server. Nothing you typed is lost. Check your connection and try again." };
}
type Action = (prev: Result, f: FormData) => Promise<Result>;
/** Form bound to a server action: shows errors inline, keeps what was typed, and reports success. */
export function Form({ action, children, submit = "Save", onDone, className = "flex flex-col gap-4", reset, footer, submitClass = "btn btn-brand" }: {
  action: Action; children?: ReactNode; submit?: ReactNode; onDone?: (r: NonNullable<Result>) => void; className?: string; reset?: boolean; footer?: ReactNode; submitClass?: string;
}) {
  const toast = useToast();
  const ref = useRef<HTMLFormElement>(null), once = useRef(""), tries = useRef(0);
  const [res, run, busy] = useActionState(async (p: Result, f: FormData) => {
    // The same key goes along until it works, so trying again after a lost answer can't record money or send a template twice.
    f.set("_once", (once.current ||= `${Date.now()}-${Math.random()}`));
    const r = await action(p, f).catch(lost); tries.current++;
    if (r?.ok !== undefined) { once.current = ""; toast(r.ok); if (reset) ref.current?.reset(); onDone?.(r); }
    return r;
  }, null);
  return (
    // onSubmit rather than action, because React clears uncontrolled fields after a form action even when it failed.
    // post, so that pressing Save before the page has fully loaded can never put a password in the address.
    <form ref={ref} method="post" className={className} onSubmit={(e) => { e.preventDefault(); if (busy) return; const f = new FormData(e.currentTarget); startTransition(() => run(f)); }}>
      {children}
      {/* A new one each time, so the same mistake twice is read out twice. */}
      {res?.error && <p key={tries.current} role="alert" className="rounded-lg bg-[#fbe9e5] px-3 py-2 font-medium text-bad">{res.error}</p>}
      {submit && <div className="flex flex-wrap items-center gap-3"><button className={submitClass} aria-disabled={busy}>{busy ? "Working…" : submit}</button>{footer}</div>}
    </form>
  );
}
/** When a finished row leaves its list, the keyboard moves on to the row that took its place instead of the top of the page. */
function holdPlace(btn: HTMLElement | null) {
  const row = btn?.closest("li"), list = row?.parentElement, at = row && list ? [...list.children].indexOf(row) : -1;
  return () => {
    let n = 0;
    const t = setInterval(() => {
      if (btn?.isConnected && n++ < 20) return;
      clearInterval(t);
      if (btn?.isConnected || document.activeElement !== document.body) return;
      const next = list?.isConnected ? list.children[Math.min(at, list.children.length - 1)] : null, h1 = document.querySelector<HTMLElement>("#page h1");
      const el = next?.querySelector<HTMLElement>("a[href], button") ?? h1;
      if (el === h1) h1?.setAttribute("tabindex", "-1");
      el?.focus({ preventScroll: true });
    }, 150);
  };
}
/** Runs a server action from a button or toggle. */
export function useRun() {
  const toast = useToast();
  const router = useRouter();
  const [busy, start] = useTransition();
  const run = (fn: () => Promise<Result>, done?: (r: NonNullable<Result>) => void) =>
    start(async () => { let dead = false; const r = await fn().catch((e) => { const x = lost(e); dead = true; return x; }); if (r?.error) toast(r.error, true); else { toast(r?.ok ?? ""); if (r) done?.(r); } if (!dead) router.refresh(); }); // Refreshing without a connection would replace the page with a browser error.
  return [run, busy] as const;
}
export function RunButton({ run: fn, children, confirm, className = "btn", label }: { run: () => Promise<Result>; children: ReactNode; confirm?: string; className?: string; label?: string }) {
  const [run, busy] = useRun();
  const [ask, setAsk] = useState(false), me = useRef<HTMLButtonElement>(null);
  // aria-disabled rather than disabled while it runs, because a disabled button drops the keyboard's place on the page.
  const go = (done?: () => void) => { if (busy) return; const back = holdPlace(me.current); run(fn, () => { done?.(); back(); }); };
  return (
    <>
      <button ref={me} type="button" className={className} aria-disabled={busy} aria-label={label} title={label} onClick={() => (confirm ? setAsk(true) : go())}>{children}</button>
      {confirm && <Modal open={ask} onClose={() => setAsk(false)} title={label ?? "Are you sure?"}>
        <p>{confirm}</p>
        <div className="mt-5 flex justify-end gap-2"><button type="button" className="btn" onClick={() => setAsk(false)}>Cancel</button><button type="button" className="btn btn-danger" aria-disabled={busy} onClick={() => go(() => setAsk(false))}>{label ?? "Confirm"}</button></div>
      </Modal>}
    </>
  );
}
/** True when the last thing someone used was a finger or a mouse. Then a choice is final. With the keyboard, every arrow key can be a change. */
export function usePointer() {
  const by = useRef(false);
  return [by, { onPointerDown: () => { by.current = true; }, onKeyDown: (e: { key: string }) => { if (e.key !== "Enter" && e.key !== "Escape" && e.key !== "Tab") by.current = false; }, onBlur: () => { by.current = false; } }] as const;
}
/** A choice that only takes effect on the button. Some browsers change a closed list with every arrow key. quick = one click or tap is enough, for filters. */
export function PickThen({ quick, value, run: fn, onPick, label, children, className = "", disabled, submit = "Change" }: { value: string; run?: (v: string) => Promise<Result>; onPick?: (v: string) => void; label: string; children: ReactNode; className?: string; disabled?: boolean; submit?: string; quick?: boolean }) {
  const [v, set] = useState(value), [run, busy] = useRun(), [pointer, watch] = usePointer();
  useEffect(() => set(value), [value]);
  return <span className="flex min-w-0 gap-2"><select className={`input ${className}`} aria-label={label} value={v} disabled={disabled || busy} {...watch} onChange={(e) => { set(e.target.value); if (quick && pointer.current) onPick?.(e.target.value); }}>{children}</select>{v !== value && <button type="button" className="btn btn-brand" disabled={busy} onClick={() => (onPick ? onPick(v) : fn && run(() => fn(v)))}>{submit}</button>}</span>;
}
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { const d = ref.current; if (!d) return; if (!open && d.open) d.close(); if (!open || d.open) return;
    d.showModal();
    // The browser would focus Close, and the first space someone types would shut the dialog. On a phone the title gets it, so the keyboard doesn't jump up.
    const field = matchMedia("(pointer: fine)").matches && d.querySelector<HTMLElement>("[data-body] :is(input:not([type=hidden]), textarea, select):not(:disabled)");
    (field || d.querySelector<HTMLElement>("h2"))?.focus();
  }, [open]);
  return (
    // React also tells an outer dialog when one inside it closes. Only its own closing counts.
    <dialog ref={ref} onClose={(e) => e.target === e.currentTarget && onClose()} onClick={(e) => e.target === e.currentTarget && onClose()} aria-labelledby={id} className={`max-h-[90dvh] w-[calc(100%-2rem)] rounded-xl bg-card p-0 text-ink ${wide ? "max-w-2xl" : "max-w-lg"}`}>
      {open && <div className="p-5"><div className="mb-4 flex items-center justify-between gap-4"><h2 id={id} tabIndex={-1} className="outline-none">{title}</h2><button type="button" className="icon-btn -m-2" aria-label="Close" onClick={onClose}><X size={18} /></button></div><div data-body="">{children}</div></div>}
    </dialog>
  );
}
export function ModalButton({ label, title, children, className = "btn", wide }: { label: ReactNode; title: string; children: (close: () => void) => ReactNode; className?: string; wide?: boolean }) {
  const [open, set] = useState(false);
  return <><button type="button" className={className} onClick={() => set(true)}>{label}</button><Modal open={open} onClose={() => set(false)} title={title} wide={wide}>{children(() => set(false))}</Modal></>;
}
export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} className="inline-flex h-10 items-center disabled:opacity-60">
      <span className={`flex h-6 w-11 items-center rounded-full border p-px transition-colors ${on ? "border-(--brand-edge) bg-brand" : "border-[#857360] bg-[#857360]"}`}><span className={`size-5 rounded-full transition-transform ${on ? "translate-x-5 bg-onbrand" : "bg-white"}`} /></span>
    </button>
  );
}
export function CopyField({ value, label }: { value: string; label: string }) {
  const toast = useToast();
  return (
    <div className="field"><span>{label}</span><div className="flex gap-2"><input className="input font-mono text-sm" readOnly value={value} aria-label={label} onFocus={(e) => e.target.select()} />
      <button type="button" className="btn" onClick={() => navigator.clipboard ? navigator.clipboard.writeText(value).then(() => toast("Copied")) : toast("Select the text and copy it", true)}>Copy</button></div></div>
  );
}
export function CreateSecret({ action, children, submit, note, label, prefixOrigin }: { action: Action; children: ReactNode; submit: string; note: string; label: string; prefixOrigin?: boolean }) {
  const [v, set] = useState<string | null>(null);
  return <div className="flex flex-col gap-3"><Form action={action} submit={submit} reset onDone={(r) => set(prefixOrigin ? location.origin + r.data : r.data)}>{children}</Form>
    {v && <div className="rounded-lg bg-sand p-3"><CopyField label={label} value={v} /><p className="hint mt-2">{note}</p></div>}</div>;
}
/** Refreshes server-rendered data when something changes in this workspace. */
export function Live({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const say = useRef(toast);
  const [state, setState] = useState<"" | "down" | "out">("");
  useEffect(() => { say.current = toast; });
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const poke = (wait = 250) => { t ??= setTimeout(() => { t = undefined; router.refresh(); }, wait); };
    let last = 0, revive = () => {}, hid = 0;
    let dropped = false, pushed = false, es: EventSource | undefined, tries = 0, retry: ReturnType<typeof setTimeout> | undefined, slow: ReturnType<typeof setTimeout> | undefined, quiet: ReturnType<typeof setTimeout> | undefined;
    void navigator.serviceWorker?.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => { pushed = !!s; });
    const hear = (data: string) => {
      if (data === "down" || data === "out") return setState(data);
      setState("");
      if (data === "again") return poke();
      const { alert, conversation } = JSON.parse(data);
      // The chat on screen updates at once. The rest can wait a little, so busy teams don't reload constantly.
      poke(conversation && !location.search.includes(conversation) ? 1500 : 250);
      if (!alert) return;
      if (document.visibilityState === "visible") return say.current(alert);
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      if (pushed) return; // This device gets the same alert from the service worker.
      // One tag per chat, so several open tabs or messages don't pile up.
      const n = new Notification(document.title.split(" · ").at(-1)!, { body: alert, tag: conversation ?? alert });
      n.onclick = () => { window.focus(); if (conversation) router.push(`/inbox?c=${conversation}`); n.close(); };
    };
    // Browsers allow six connections per site without HTTP/2, so with seven tabs open nothing would load. One tab listens and tells the others.
    const all = "BroadcastChannel" in window ? new BroadcastChannel(`live:${id}`) : null, over = new AbortController();
    if (all) all.onmessage = (e) => hear(e.data);
    const tell = (data: string) => { hear(data); all?.postMessage(data); };
    const listen = (late: boolean) => {
      const mine = (es = new EventSource("/api/events"));
      dropped = late;
      es.onmessage = (e) => tell(e.data);
      const again = () => {
        // The browser gives up for good on an error page, for example while the server restarts for an update. So this keeps trying.
        es?.close(); clearTimeout(quiet); clearTimeout(retry);
        retry = setTimeout(async () => {
          const r = await fetch("/api/events?check=1", { cache: "no-store" }).catch(() => null);
          if (over.signal.aborted || es !== mine) return; // Coming back to the app may have opened a new line meanwhile.
          if (r?.status === 401) { clearTimeout(slow); tell("out"); }
          listen(true);
        }, Math.min(30_000, 2000 * 2 ** tries++));
      };
      const gone = () => { dropped = true; slow ??= setTimeout(() => tell("down"), 8000); }; // A short gap isn't worth mentioning.
      // The server says hello every 25 seconds. Silence means the line is dead, even if nobody said so.
      const hello = () => { last = Date.now(); clearTimeout(quiet); quiet = setTimeout(() => { gone(); again(); }, 60_000); };
      revive = () => { gone(); es?.close(); clearTimeout(quiet); clearTimeout(retry); listen(true); };
      hello();
      es.addEventListener("beat", hello);
      es.onerror = () => { gone(); if (es?.readyState === EventSource.CLOSED) again(); };
      es.onopen = () => { tries = 0; clearTimeout(slow); slow = undefined; if (dropped) { dropped = false; tell("again"); } }; // Catch up on anything missed while offline.
    };
    // A phone freezes the page in the background, and its connection dies unseen. Coming back shows what's new at once.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") { hid = Date.now(); return; }
      if (Date.now() - hid > 20_000) poke(0);
      if (last && Date.now() - last > 35_000) revive();
    }, { signal: over.signal });
    // The lock passes to another tab by itself when this one closes. Without HTTPS there are no locks, so each tab listens on its own.
    if (all && navigator.locks) {
      const asked = Date.now();
      void navigator.locks.request(`live:${id}`, { signal: over.signal }, () => new Promise<void>((done) => { if (over.signal.aborted) return done(); over.signal.addEventListener("abort", () => done()); listen(Date.now() - asked > 1000); })).catch(() => {});
    } else listen(false);
    return () => { over.abort(); clearTimeout(retry); clearTimeout(slow); clearTimeout(quiet); es?.close(); all?.close(); clearTimeout(t); };
  }, [router, id]);
  return <div role="status" className="pointer-events-none fixed inset-x-0 top-2 z-50 flex justify-center px-4">{state && <p className="toast pointer-events-auto rounded-lg bg-ink px-4 py-2.5 font-medium text-white shadow-lg">{state === "down" ? "Connection lost. New messages will show when it's back." : <>You&apos;ve been signed out. <a className="underline underline-offset-3" href="/login">Sign in again</a></>}</p>}</div>;
}
export function LocalTime({ at, mode = "smart" }: { at: Date | string; mode?: "smart" | "full" | "time" | "date" }) {
  const [s, set] = useState("");
  useEffect(() => {
    const d = new Date(at), today = new Date().toDateString() === d.toDateString();
    const time = () => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), date = () => d.toLocaleDateString([], { day: "numeric", month: "short" });
    set(mode === "time" ? time() : mode === "date" ? date() : mode === "full" ? d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : today ? time() : date());
  }, [at, mode]);
  return <time dateTime={new Date(at).toISOString()}>{s}</time>;
}
