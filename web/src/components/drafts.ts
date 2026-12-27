/** Unsent replies and notes, kept per person and chat for a day, also when a phone closes the app. On a shared screen they live only in this page's memory, so locking it clears them. */
const memory = new Map<string, string>(), P = "draft:", DAY = 86_400_000;
const old = (raw: string | null) => { try { return !(Date.now() - JSON.parse(raw!).at < DAY); } catch { return true; } };
export function readDraft(key: string, shared: boolean): string {
  try {
    if (shared) return memory.get(key) ?? "";
    for (const k of Object.keys(localStorage)) if (k.startsWith(P) && old(localStorage.getItem(k))) localStorage.removeItem(k);
    const raw = localStorage.getItem(P + key); return raw ? JSON.parse(raw).t : "";
  } catch { return ""; }
}
export function saveDraft(key: string, shared: boolean, text: string) {
  try {
    if (shared) { if (text) memory.set(key, text); else memory.delete(key); } else if (text) localStorage.setItem(P + key, JSON.stringify({ t: text, at: Date.now() })); else localStorage.removeItem(P + key);
  } catch { /* Private browsing can refuse storage. The reply is still on screen. */ }
}
export function clearDrafts() { memory.clear(); try { for (const s of [localStorage, sessionStorage]) Object.keys(s).filter((k) => k.startsWith(P)).forEach((k) => s.removeItem(k)); } catch { /* Nothing was stored. */ } }
/** Replies still on their way, so opening the chat again doesn't offer them as unsent. Resolves to true when it all left. */
export const leaving = new Map<string, Promise<boolean>>();
