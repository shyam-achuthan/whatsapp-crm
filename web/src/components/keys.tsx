"use client";
import { useEffect, useState } from "react";
/** Alt with a letter, so nothing happens by accident while typing, and a screen reader's own keys stay free. */
export const KEYS = { next: ["N", "Next chat"], pass: ["H", "Hand over"], close: ["C", "Close or reopen the chat"], note: ["P", "Private note, or back to the message"], find: ["S", "Search chats"] } as const;
/** Put on the button that a shortcut presses. */
export const keyFor = (k: keyof typeof KEYS) => ({ "data-key": KEYS[k][0], "aria-keyshortcuts": `Alt+${KEYS[k][0]}` });
const OFF = "keys-off", off = () => { try { return localStorage.getItem(OFF) === "1"; } catch { return false; } };
/** Some keyboards type letters such as ć with the same keys. Remembered on this computer. */
export function KeysSwitch() {
  const [on, set] = useState(true);
  useEffect(() => set(!off()), []);
  return <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={on} onChange={(e) => { set(e.target.checked); try { localStorage.setItem(OFF, e.target.checked ? "0" : "1"); } catch { /* Then it lasts until the page is closed. */ } }} />Use shortcuts on this computer</label>;
}
/** Presses the button that is on screen, so a shortcut can never do more than the person could with a click. */
export function Shortcuts() {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (off() || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat || e.isComposing || document.querySelector("dialog[open]")) return;
      // Alt types accents on a Mac, so there the key's place says which letter was meant.
      const letter = /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : e.code.replace("Key", "");
      const el = [...document.querySelectorAll<HTMLElement>(`[data-key="${CSS.escape(letter)}"]`)].find((x) => x.offsetParent && !(x as HTMLButtonElement).disabled);
      if (!el) return;
      e.preventDefault();
      if (el instanceof HTMLInputElement) { el.focus(); el.select(); } else el.click();
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);
  return null;
}
