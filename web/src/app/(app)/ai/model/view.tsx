"use client";
import { useState } from "react";
import { removeBrain, saveBrain } from "@/app/actions/settings";
import Link from "@/components/link";
import { Page } from "@/components/bits";
import { Form, RunButton } from "@/components/ui";
import { CHECKED, MIN_SCORE, modelOf, per1000, PROVIDERS, tierOf, topOf, type Provider } from "@/lib/models";
import { Lighter, Meter, TierTag } from "../meter";

const money = (n: number) => (n < 1 ? "Under $1" : `About $${n < 10 ? n.toFixed(1).replace(".0", "") : Math.round(n).toLocaleString("en")}`);
interface P { now: { provider: Provider; model: string; engine: "own" | "shared" | "none" }; /** The model on the shared key, when there is one. */ shared: string | null; staff: boolean; use: { read: number; written: number; mine: boolean } }
export function Choose({ now, shared, staff, use }: P) {
  const [p, setP] = useState<Provider>(now.provider), c = PROVIDERS[p];
  const first = (x: Provider) => (x === now.provider && modelOf(x, now.model) ? now.model : topOf(x).id);
  const [id, setId] = useState(first(now.provider)), m = modelOf(p, id) ?? topOf(p), top = topOf(p), light = tierOf(m) === "lighter";
  const saved = now.engine === "own" && p === now.provider, onShared = !saved && p === "claude" && !!shared;
  const pick = (x: Provider) => { setP(x); setId(first(x)); };
  const cost = (x: typeof m) => per1000(x, use);
  return (
    <Page title="Choose your AI" intro={<Link className="link" href="/ai">Back to AI replies</Link>}>
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="flex min-w-0 flex-col gap-6">
          <fieldset className="card"><legend className="float-left mb-4 w-full text-lg font-semibold">Provider</legend>
            <div className="clear-both grid gap-2 sm:grid-cols-2">{(Object.keys(PROVIDERS) as Provider[]).map((x) => <label key={x} className="choice items-start! py-2.5"><input type="radio" name="pick_provider" value={x} checked={p === x} onChange={() => pick(x)} className="mt-1" /><span className="min-w-0"><span className="block font-semibold">{PROVIDERS[x].name}</span><span className="hint block font-normal">{PROVIDERS[x].about}</span></span></label>)}</div></fieldset>
          <fieldset className="card"><legend className="float-left mb-1 w-full text-lg font-semibold">Model</legend><p className="hint clear-both mb-4">A higher score usually means fewer mistakes.</p>
            <div className="flex flex-col gap-2">{c.models.map((x) => <label key={x.id} className="choice items-start! py-2.5"><input type="radio" name="pick_model" value={x.id} checked={m.id === x.id} onChange={() => setId(x.id)} className="mt-1" />
              <span className="grid min-w-0 flex-1 gap-x-4 gap-y-2 sm:grid-cols-[1fr_auto]"><span className="min-w-0"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-semibold">{x.name}</span><TierTag tier={tierOf(x)} /></span><span className="hint mt-0.5 block font-normal">{x.note}</span></span>
                <span className="flex flex-wrap items-center gap-x-4 gap-y-1 font-normal sm:flex-col sm:items-end"><Meter score={x.score} tier={tierOf(x)} /><span className="hint tabular-nums">{money(cost(x))} per 1,000 answers</span></span></span></label>)}</div>
            <p className="hint mt-4">Every model here can use your tools and scores at least {MIN_SCORE} out of 100. Scores: Artificial Analysis Intelligence Index, each model at its best setting. Checked {CHECKED}. Costs are estimates {use.mine ? "from the length of your own recent answers" : "for answers of typical length"}, before any discount or tax.</p></fieldset>
        </div>
        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-6">
          <section className="card"><Form action={saveBrain} submit="Test and save"><input type="hidden" name="provider" value={p} /><input type="hidden" name="model" value={m.id} /><div><p className="hint">You chose</p><h2 className="break-words">{m.name}</h2><p className="hint">{c.name}</p></div>
            {light ? <><div className="grid grid-cols-[minmax(0,auto)_1fr] items-center gap-x-4 gap-y-2"><span className="font-medium">{m.name}</span><Meter wide score={m.score} tier="lighter" /><span className="text-muted">{top.name}</span><Meter wide score={top.score} tier={tierOf(top)} /></div>
              <Lighter name={m.name} top={top.name}><label className="mt-3 flex items-start gap-2 border-t border-[#e6cf93] pt-3 font-semibold"><input key={m.id} type="checkbox" name="lighter_ok" className="mt-1" defaultChecked={now.engine !== "none" && p === now.provider && m.id === now.model} />I understand, and I will check its answers</label></Lighter>
              <button type="button" className="btn self-start" onClick={() => setId(top.id)}>Use {top.name} instead</button></>
              : <Meter wide score={m.score} tier={tierOf(m)} />}
            <label className="field"><span>{c.keyName}{onShared && " (optional)"}</span><input key={p} className="input" type="password" name="ai_key" autoComplete="off" spellCheck={false} placeholder={saved ? "Saved. Enter a new key to replace it." : c.keyHint} />
              <small>{onShared ? staff ? "Leave empty to use the shared key." : `Leave empty to use the shared key with ${modelOf("claude", shared!)?.name ?? shared}. Other models need your own key.` : "Stored encrypted. The provider bills you directly."} <a className="link" href={c.keyUrl} target="_blank" rel="noreferrer">Get a key</a></small>
              {p === "vertex" && <small>The service account needs the Vertex AI User role.</small>}</label>
            {now.engine === "own" && !saved && <p className="hint">This replaces your saved {PROVIDERS[now.provider].name} key.</p>}
            <p className="hint">Customers&apos; messages, your saved answers and look-up results are sent to {c.where}.</p>
            <p className="hint">Saving runs a small test first, without customer data. If it fails, nothing changes.</p></Form></section>
          {now.engine === "own" && <RunButton className="btn btn-danger self-start" label="Remove saved key" confirm={`Remove your ${PROVIDERS[now.provider].name} key? ${shared ? "Replies go back to the shared key." : "Only saved answers are sent after that."}`} run={() => removeBrain()}>Remove saved key</RunButton>}
        </div>
      </div>
    </Page>
  );
}
