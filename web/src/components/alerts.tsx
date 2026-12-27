"use client";
import { BellRing, Share } from "lucide-react";
import { useEffect, useState } from "react";
import { addDevice, dropDevice, pushKey, testPush } from "@/app/actions/push";
import { deviceName } from "@/lib/util";
import { LocalTime, RunButton, useToast } from "@/components/ui";

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const device = () => deviceName(navigator.userAgent);
type State = "loading" | "off" | "on" | "blocked" | "install" | "none";

/** Turns alerts on for this phone or browser. With hideWhenOn it disappears once that's done. */
export function DeviceAlerts({ hideWhenOn }: { hideWhenOn?: boolean }) {
  const [state, set] = useState<State>("loading"), [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { void (async () => {
    const ios = /iPhone|iPad/.test(navigator.userAgent), installed = matchMedia("(display-mode: standalone)").matches;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return set(ios && !installed ? "install" : "none");
    if (Notification.permission === "denied") return set("blocked");
    const reg = await navigator.serviceWorker.getRegistration();
    set((await reg?.pushManager.getSubscription()) ? "on" : "off");
  })(); }, []);
  async function on() {
    setBusy(true);
    try {
      if ((await Notification.requestPermission()) !== "granted") { set("blocked"); return; }
      const key = await pushKey();
      if (!key?.data) throw new Error();
      await navigator.serviceWorker.register("/sw.js");
      const reg = await navigator.serviceWorker.ready;
      await (await reg.pushManager.getSubscription())?.unsubscribe();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key.data) });
      const r = await addDevice(sub.toJSON(), device());
      if (r?.error) { await sub.unsubscribe(); toast(r.error, true); return; }
      set("on"); toast(r?.ok ?? "");
    } catch { toast("This browser couldn't turn on alerts. Check its notification settings and try again.", true); } finally { setBusy(false); }
  }
  async function off() {
    setBusy(true);
    const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (sub) { await dropDevice({ endpoint: sub.endpoint }); await sub.unsubscribe(); }
    set("off"); setBusy(false); toast("Alerts are off for this device");
  }
  if (state === "loading" || (state === "none" && hideWhenOn)) return null;
  if (state === "off") return <button type="button" className="btn" disabled={busy} onClick={on}><BellRing size={16} aria-hidden />{busy ? "Turning on…" : "Turn on alerts on this device"}</button>;
  if (state === "on") return hideWhenOn ? null : <div className="flex flex-wrap items-center gap-2"><span className="mr-2 font-medium text-good">Alerts are on for this device</span><RunButton run={testPush}>Send a test</RunButton><button type="button" className="btn" disabled={busy} onClick={off}>Turn off</button></div>;
  return <p className="hint max-w-[48ch]">{state === "blocked" ? "Alerts are blocked for this site. Allow notifications in your browser settings, then reload." : state === "install" ? <>To get alerts on this phone, tap <Share size={14} aria-label="Share" className="inline" /> and choose Add to Home Screen. Then open the app from there.</> : "This browser can't show alerts. Use Chrome, Edge, Firefox or Safari over https."}</p>;
}
export function DeviceList({ devices }: { devices: { id: string; label: string; created_at: Date }[] }) {
  if (!devices.length) return null;
  return <ul className="mt-4 divide-y divide-line border-y border-line">{devices.map((d) => <li key={d.id} className="flex items-center justify-between gap-3 py-2"><span>{d.label || "Unknown device"}<span className="hint block">Added <LocalTime at={d.created_at} mode="full" /></span></span><RunButton label={`Remove ${d.label}`} run={() => dropDevice({ id: d.id })}>Remove</RunButton></li>)}</ul>;
}
/** On a phone, the one thing that decides whether a reply is fast. Goes away once it's on, or when put off. */
export function PhoneAlerts() {
  const [show, set] = useState(false);
  useEffect(() => { try { set(matchMedia("(pointer: coarse)").matches && !localStorage.getItem("alerts-later") && !("Notification" in window && Notification.permission === "granted") && ("PushManager" in window || /iPhone|iPad/.test(navigator.userAgent))); } catch { /* Storage can be off. */ } }, []);
  if (!show) return null;
  return <div className="rounded-lg bg-sand p-3"><p className="mb-2 font-medium">Hear about new customers when the app is closed</p><DeviceAlerts hideWhenOn /><button type="button" className="link mt-2 min-h-10" onClick={() => { set(false); try { localStorage.setItem("alerts-later", "1"); } catch { /* Nothing to remember it in. */ } }}>Not now</button></div>;
}
