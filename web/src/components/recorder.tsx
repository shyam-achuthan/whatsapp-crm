"use client";
import { Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { webmToOgg } from "@/lib/ogg";
import { useToast } from "@/components/ui";

const LONGEST = 5 * 60;
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
/** Browsers only allow the microphone on HTTPS or this computer. */
export const canRecord = () => typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
async function pack(b: Blob): Promise<File> {
  const type = b.type.split(";")[0];
  if (type === "audio/webm") return new File([webmToOgg(new Uint8Array(await b.arrayBuffer()))], "Voice note.ogg", { type: "audio/ogg" });
  return type === "audio/ogg" ? new File([b], "Voice note.ogg", { type }) : new File([b], "Voice note.m4a", { type: "audio/mp4" });
}
/** Replaces the message box while it records. Stopping puts the note with the files to send, where it can be played first. */
export function Recorder({ onNote, onEnd }: { onNote: (f: File) => void; onEnd: () => void }) {
  const [secs, setSecs] = useState(0), [on, setOn] = useState(false), rec = useRef<MediaRecorder | null>(null), keep = useRef(false), level = useRef<HTMLSpanElement>(null), stop = useRef<HTMLButtonElement>(null), toast = useToast();
  const back = useRef({ onNote, onEnd, toast }); back.current = { onNote, onEnd, toast };
  useEffect(() => {
    let gone = false, mic: MediaStream | undefined, sound: AudioContext | undefined, tick: ReturnType<typeof setInterval> | undefined, frame = 0;
    keep.current = false;
    navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }).then((m) => {
      mic = m; if (gone) return m.getTracks().forEach((t) => t.stop());
      const mime = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t)), r = new MediaRecorder(m, { mimeType: mime, audioBitsPerSecond: 32_000 }), parts: Blob[] = [], began = performance.now();
      rec.current = r; r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      r.onstop = async () => {
        if (!keep.current) return;
        if (performance.now() - began < 700) back.current.toast("That was too short. Press Stop when you've finished speaking.", true);
        else try { back.current.onNote(await pack(new Blob(parts, { type: r.mimeType }))); } catch { back.current.toast("That recording didn't work. Please try again.", true); }
        back.current.onEnd();
      };
      r.start(1000); setOn(true); requestAnimationFrame(() => stop.current?.focus());
      tick = setInterval(() => { const s = (performance.now() - began) / 1000; setSecs(s);
        dispatchEvent(new Event("pointermove")); // Speaking is work too, so a shared screen doesn't lock halfway.
        if (s >= LONGEST && r.state === "recording") { keep.current = true; r.stop(); } }, 250);
      // A level that moves is how people know the microphone hears them.
      sound = new AudioContext(); const a = sound.createAnalyser(), d = new Uint8Array(a.fftSize = 256); sound.createMediaStreamSource(m).connect(a);
      const draw = () => { a.getByteTimeDomainData(d); let top = 0; for (const x of d) top = Math.max(top, Math.abs(x - 128)); if (level.current) level.current.style.transform = `scaleX(${Math.max(0.02, Math.min(1, top / 60))})`; frame = requestAnimationFrame(draw); }; draw();
    }).catch((e) => { if (gone) return; back.current.toast((e as Error).name === "NotAllowedError" ? "Your browser is blocking the microphone. Allow it in the address bar, then try again." : "No microphone was found.", true); back.current.onEnd(); });
    return () => { gone = true; clearInterval(tick); cancelAnimationFrame(frame); if (rec.current?.state === "recording") rec.current.stop(); mic?.getTracks().forEach((t) => t.stop()); void sound?.close(); };
  }, []);
  return <div className="flex min-h-16 flex-1 items-center gap-3 rounded-lg border border-line bg-sand px-3" onKeyDown={(e) => { if (e.key === "Escape") onEnd(); }}>
    <span className={`size-2.5 shrink-0 rounded-full bg-bad ${on ? "beat" : "opacity-30"}`} aria-hidden /><span className="font-semibold tabular-nums" aria-hidden>{clock(secs)}</span><span role="status" className="sr-only">{on ? "Recording" : "Waiting for the microphone"}</span>
    <span className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-line"><span ref={level} className="block h-full origin-left rounded-full bg-ink" style={{ transform: "scaleX(0)" }} /></span>
    <button type="button" className="icon-btn" aria-label="Throw away recording" onClick={onEnd}><X size={18} /></button>
    <button ref={stop} type="button" className="btn btn-brand" disabled={!on} onClick={() => { keep.current = true; rec.current?.stop(); }}><Square size={14} fill="currentColor" aria-hidden />Stop</button></div>;
}
/** Lets someone hear a sound before it goes out. */
export function Listen({ file }: { file: File }) {
  const [src, set] = useState("");
  useEffect(() => { const u = URL.createObjectURL(file); set(u); return () => URL.revokeObjectURL(u); }, [file]);
  return src ? <audio controls src={src} className="h-10 max-w-full" aria-label={`Listen to ${file.name}`} /> : null;
}
