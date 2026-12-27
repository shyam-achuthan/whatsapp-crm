"use client";
import { useState } from "react";
import { endSessions, finishCodes, newSpareCodes, startCodes, stopCodes } from "@/app/actions/auth";
import { CopyField, Form, LocalTime, Modal, ModalButton, RunButton, useToast } from "@/components/ui";

const Password = () => <label className="field"><span>Your password</span><input className="input" type="password" name="password" required autoComplete="current-password" /></label>;
const Code = () => <label className="field"><span>Code from the app</span><input className="input max-w-44 tabular-nums" name="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={12} /></label>;
function Spare({ list, done }: { list: string[]; done: () => void }) {
  const toast = useToast(), text = list.join("\n");
  return <div className="flex flex-col gap-4"><p>Keep these spare codes somewhere safe, not on the same phone. Each one works once if you don&apos;t have your phone. You won&apos;t see them again.</p>
    <ul className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg bg-sand p-4 font-mono tabular-nums">{list.map((c) => <li key={c}>{c}</li>)}</ul>
    <div className="flex flex-wrap gap-2"><button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(text).then(() => toast("Copied"), () => toast("Select the codes and copy them.", true))}>Copy</button><button type="button" className="btn btn-brand" onClick={done}>I&apos;ve saved them</button></div></div>;
}
function SetUp({ show }: { show: (l: string[]) => void }) {
  const [made, setMade] = useState<{ secret: string; url: string; qr: string } | null>(null);
  if (!made) return <Form action={startCodes} submit="Continue" onDone={(r) => setMade(r.data)}><p>You need an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or 1Password.</p><Password /></Form>;
  return <Form key="check" action={finishCodes} submit="Turn on" onDone={(r) => show(r.data)}>
    <p>Scan this with the authenticator app, then type the code it shows.</p>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={made.qr} alt="Square code to scan with your authenticator app. The key below does the same." width={180} height={180} className="rounded-lg border border-line" />
    <CopyField label="Or type this key" value={made.secret} /><p><a className="link" href={made.url}>Open in an app on this phone</a></p><Code /></Form>;
}
export function Codes({ on, left }: { on: Date | null; left: number }) {
  // Turning codes on refreshes the page and replaces the set-up dialog, so the spare codes live out here.
  const [list, setList] = useState<string[] | null>(null);
  return <>{!on ? <ModalButton title="Turn on sign-in codes" label="Turn on sign-in codes">{() => <SetUp show={setList} />}</ModalButton>
    : <><p className="mb-4"><span className="font-medium text-good">On</span> since <LocalTime at={on} />. <span className={left < 3 ? "font-medium text-bad" : ""}>{left} spare {left === 1 ? "code" : "codes"} left.</span></p><div className="flex flex-wrap gap-2">
      <ModalButton title="New spare codes" label="New spare codes">{(close) => <Form action={newSpareCodes} submit="Make new codes" onDone={(r) => { close(); setList(r.data); }}><p>The old ones stop working.</p><Password /></Form>}</ModalButton>
      <ModalButton title="Turn off sign-in codes" label="Turn off">{(close) => <Form action={stopCodes} submit="Turn off" submitClass="btn btn-danger" onDone={close}><p>After this, your password alone is enough to sign in.</p><Password /><Code /></Form>}</ModalButton></div></>}
    <Modal open={!!list} onClose={() => setList(null)} title="Your spare codes">{list && <Spare list={list} done={() => setList(null)} />}</Modal></>;
}
export function Sessions({ list }: { list: { id: string; device: string; created_at: Date; seen_at: Date; here: boolean }[] }) {
  return <><ul className="divide-y divide-line border-y border-line">{list.map((s) => <li key={s.id} className="flex items-center justify-between gap-3 py-2.5"><span>{s.device || "Unknown device"}{s.here && <span className="tag ml-2">This one</span>}<span className="hint block">Signed in <LocalTime at={s.created_at} />{!s.here && <>, last used <LocalTime at={s.seen_at} /></>}</span></span>{!s.here && <RunButton run={() => endSessions(s.id)} label={`Sign out ${s.device || "device"}`}>Sign out</RunButton>}</li>)}</ul>
    {list.length > 2 && <div className="mt-4"><RunButton run={() => endSessions()} confirm="Every other phone and computer has to sign in again." label="Sign out everywhere else">Sign out everywhere else</RunButton></div>}</>;
}
