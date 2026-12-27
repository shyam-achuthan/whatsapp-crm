"use client";
import { ArrowLeft } from "lucide-react";
import Link from "@/components/link";
import { useRef, useState } from "react";
import { pinSignIn } from "@/app/actions/desks";
import { Form } from "@/components/ui";
export function WhoIsIt({ people }: { people: { id: string; name: string }[] }) {
  const [who, set] = useState<{ id: string; name: string } | null>(null), pin = useRef<HTMLInputElement>(null);
  if (who) return <div><button className="btn mb-6" onClick={() => set(null)}><ArrowLeft size={16} aria-hidden />Someone else</button><h1 className="mb-6">Hello, {who.name.split(" ")[0]}</h1>
    <Form action={async (p, f) => { const r = await pinSignIn(p, f); if (r?.error && pin.current) { pin.current.value = ""; pin.current.focus(); } return r; }} submit="Sign in"><input type="hidden" name="user" value={who.id} /><label className="field max-w-56"><span>Your 4-digit PIN</span><input ref={pin} className="input text-center text-2xl! tracking-[.5em]" type="password" name="pin" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" autoFocus required onChange={(e) => { if (/^\d{4}$/.test(e.target.value)) e.target.form?.requestSubmit(); }} /></label></Form>
    <Link className="link mt-6 inline-block" href="/login?password=1">Use my password instead</Link></div>;
  return <><h1 className="mb-6">Who&apos;s working?</h1>
    {people.length ? <ul className="stagger grid gap-2 sm:grid-cols-2">{people.map((p) => <li key={p.id}><button className="card flex w-full items-center gap-3 text-left font-semibold transition-colors hover:bg-sand" onClick={() => set(p)}><span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-sand">{p.name[0]}</span><span className="truncate">{p.name}</span></button></li>)}</ul> : <p className="text-muted">Nobody has a PIN yet. Sign in with your password once, then set a PIN in Your account.</p>}
    <Link className="link mt-6 inline-block" href="/login?password=1">Sign in with a password</Link></>;
}
