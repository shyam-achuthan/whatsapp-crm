"use client";
import { Plus, Trash2 } from "lucide-react";
import Link from "@/components/link";
import { useState } from "react";
import { addReadyGuard, checkRun, deleteFaq, deleteGuard, saveGuard, saveAi, saveFaq, tryAi } from "@/app/actions/settings";
import { contactName, Page } from "@/components/bits";
import { Lighter, Meter, TierTag } from "./meter";
import type { Tier } from "@/lib/models";
import { Form, LocalTime, Modal, RunButton } from "@/components/ui";
type Faq = { id: string; question: string; answer: string };
type Guard = { id: string; name: string; phrases: string[]; reply: string; checks: "both" | "draft" };
export interface Run { id: string; action: string; reason: string | null; created_at: Date; conversation_id: string; seq: string | null; name: string; username: string | null; wa_id: string | null; question: string | null; answer: string | null; status: string | null }
export interface Count { replies: number; handed: number; left: number; fixed: number }
interface P { guards: Guard[]; ready: { key: string; name: string }[]; faqs: Faq[]; runs: Run[]; count: Count; ws: { ai_enabled: boolean; ai_instructions: string; handoff_message: string }; engine: "own" | "shared" | "none"; brain: { provider: string; model: string; score: number | null; tier: Tier | null; top: string } }
export function AiView({ guards, ready, faqs, runs, count, ws, engine, brain }: P) {
  const [edit, setEdit] = useState<Faq | "new" | null>(null);
  const [res, setRes] = useState<{ action: string; reply: string; reason: string } | null>(null);
  const [topic, setTopic] = useState<Guard | "new" | null>(null), t = topic === "new" ? null : topic;
  const [fix, setFix] = useState<Run | null>(null), [ask, setAsk] = useState("");
  const shut = () => { setEdit(null); setFix(null); };
  const cur = edit === "new" ? null : edit;
  const todo = faqs.filter((f) => f.answer.startsWith("[Add")).length;
  return (
    <Page title="AI replies" intro="Answers customers from what you write here, in their language. Hands over to a person when it isn't sure or they ask.">
      {engine === "none" && <p className="mb-6 rounded-xl border border-[#d8b45f] bg-[#fff5d6] px-4 py-3"><strong>Basic mode.</strong> Without an AI, replies are exact saved answers, sent only when a question closely matches. <Link className="link" href="/ai/model">Choose your AI</Link></p>}
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="flex flex-col gap-6">
          <section className="card"><div className="mb-3 flex items-center justify-between gap-3"><div><h2>Questions and answers</h2>{todo > 0 && <p className="font-medium text-bad">{todo} still need your answer. The AI ignores them until then.</p>}</div><button className="btn" onClick={() => setEdit("new")}><Plus size={16} aria-hidden />Add</button></div>
            <ul className="divide-y divide-line">{faqs.map((f) => <li key={f.id} className="flex items-start gap-2 py-3"><button className="min-w-0 flex-1 text-left" onClick={() => setEdit(f)}><span className="block font-semibold">{f.question}</span><span className={`block break-words ${f.answer.startsWith("[Add") ? "text-bad" : "text-muted"}`}>{f.answer}</span></button><RunButton className="icon-btn" label="Delete answer" confirm={`Delete "${f.question}"?`} run={() => deleteFaq(f.id)}><Trash2 size={17} /></RunButton></li>)}{!faqs.length && <li className="py-6 text-muted">Add the questions customers ask most.</li>}</ul></section>
          <section className="card"><div className="mb-3 flex items-start justify-between gap-3"><div><h2>Off-limits topics</h2><p className="hint">A person always answers these. The AI and your automation rules never do.</p></div><button className="btn" onClick={() => setTopic("new")}><Plus size={16} aria-hidden />Add</button></div>
            <ul className="divide-y divide-line">{guards.map((g) => <li key={g.id} className="flex items-start gap-2 py-3"><button className="min-w-0 flex-1 text-left" onClick={() => setTopic(g)}><span className="block font-semibold">{g.name}</span><span className="block truncate text-muted">{g.phrases.join(", ").replaceAll("*", "") || "Recognised by its name only"}</span><span className="hint">{g.checks === "both" ? "Checks questions and replies" : "Checks replies only"}</span></button><RunButton className="icon-btn" label={`Remove ${g.name}`} confirm={`Remove "${g.name}"? The AI may answer these questions again.`} run={() => deleteGuard(g.id)}><Trash2 size={17} /></RunButton></li>)}{!guards.length && <li className="py-4 text-muted">Add anything the AI must not touch, such as medical advice or price promises.</li>}</ul>
            {ready.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{ready.map((r) => <RunButton key={r.key} run={() => addReadyGuard(r.key)}>Add {r.name.toLowerCase()}</RunButton>)}</div>}</section>
          <section className="card"><h2 className="mb-4">Behaviour</h2><Form action={saveAi}>
            <label className="flex items-center gap-2 font-semibold"><input type="checkbox" name="ai_enabled" defaultChecked={ws.ai_enabled} />Reply automatically to new messages</label>
            <label className="field"><span>Instructions</span><textarea className="input" rows={6} name="ai_instructions" defaultValue={ws.ai_instructions} placeholder="What you sell, tone of voice, details to collect, topics to avoid" /></label>
            <label className="field"><span>Message when handing over</span><textarea className="input" rows={2} name="handoff_message" defaultValue={ws.handoff_message} /><small>{engine === "none" ? "Leave empty to hand over silently." : "Sent in the customer's language. Leave empty to hand over silently."}</small></label>
          </Form></section>
        </div>
        <div className="flex flex-col gap-6">
          {engine !== "none" && <section className="card"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="hint">Who answers</p><h2 className="break-words">{brain.model}</h2><p className="hint">{brain.provider}, {engine === "own" ? "billed to your key" : "on the shared key"}</p></div><Link className="btn shrink-0" href="/ai/model">Change</Link></div>
            {brain.score !== null && brain.tier && <div className="mt-4 flex items-center gap-3"><Meter score={brain.score} tier={brain.tier} /><TierTag tier={brain.tier} /></div>}
            {brain.tier === "lighter" && <div className="mt-4"><Lighter short name={brain.model} top={brain.top} /></div>}</section>}
          <section className="card"><h2 className="mb-1">Try it</h2><p className="hint mb-3">{ask ? "Ask the same question again to see the new answer. Nothing is sent to customers." : "Nothing is sent to customers."}</p><Form action={tryAi} submit="Ask" onDone={(r) => setRes(r.data)}><textarea key={ask} defaultValue={ask} className="input" name="question" rows={2} aria-label="Customer question" placeholder="Weekend pe delivery hai?" required /><label className="field"><span>Ask as this customer (optional)</span><input className="input" name="phone" inputMode="tel" placeholder="+91 98000 00001" /><small>Used for lookups such as their orders.</small></label></Form>
            {res && <div className="mt-4">{res.action === "reply" ? <div className="rounded-xl bg-brand px-3.5 py-2 whitespace-pre-wrap text-onbrand">{res.reply}</div> : <><p className="rounded-lg bg-ink px-3 py-2 font-semibold text-white">Hands over to a person</p>{res.reply && <div className="mt-2 rounded-xl bg-brand px-3.5 py-2 whitespace-pre-wrap text-onbrand">{res.reply}</div>}</>}<p className="hint mt-1">{res.reason}</p></div>}</section>
          <section className="card"><h2>Check its answers</h2><p className="hint mb-3 tabular-nums">Last 7 days: {count.replies} answered, {count.handed} handed over{count.fixed > 0 && `, ${count.fixed} fixed by you`}. {count.left > 0 ? `${count.left} to look at.` : count.replies + count.handed > 0 && "You've looked at all of them."}</p>
            <ul className="divide-y divide-line border-t border-line">{runs.map((r) => <li key={r.id} className="py-4"><div className="flex items-baseline justify-between gap-3"><Link className="link min-w-0 truncate" href={`/inbox?c=${r.conversation_id}${r.seq ? `&m=${r.seq}` : ""}`}>{contactName(r)}</Link><span className="hint shrink-0"><LocalTime at={r.created_at} /></span></div>
              {r.question && <p className="mt-2 line-clamp-4 break-words whitespace-pre-wrap">{r.question}</p>}
              {r.answer ? <p className="mt-2 border-l-2 border-brand pl-3 break-words whitespace-pre-wrap">{r.answer}{r.status === "failed" && <span className="block font-medium text-bad">Not delivered</span>}</p> : <p className="mt-2 font-medium">{r.action === "reply" ? "Answered" : "Handed over to a person"}</p>}
              <p className="hint mt-1">{r.reason}</p>
              <div className="mt-2 flex gap-2"><RunButton label={`Fine: ${contactName(r)}`} run={() => checkRun(r.id, "fine")}>Fine</RunButton><button type="button" className="btn" aria-label={`Fix the answer for ${contactName(r)}`} onClick={() => { setFix(r); setEdit("new"); }}>{r.action === "reply" ? "Fix" : "Add an answer"}</button></div></li>)}
              {!runs.length && <li className="py-4 text-muted">{count.replies + count.handed ? "Nothing left to check." : "Nothing yet. Answers appear here once customers write."}</li>}</ul></section>
        </div>
      </div>
      <Modal open={!!edit} onClose={shut} title={cur ? "Edit answer" : fix ? "What should it say?" : "Add answer"}><Form key={cur?.id ?? fix?.id ?? "new"} action={saveFaq} submit="Save answer" onDone={() => { if (fix?.question) { setAsk(fix.question); setRes(null); } shut(); }}>{fix && <><input type="hidden" name="run" value={fix.id} /><p className="hint">Nothing is sent to {contactName(fix)}. The AI uses this answer from now on. Take out names and anything only this customer should know. If a saved answer is wrong, change that one too.</p></>}<input type="hidden" name="id" value={cur?.id ?? ""} /><label className="field"><span>Question</span><input className="input" name="question" required defaultValue={cur?.question ?? fix?.question?.slice(0, 500)} /></label><label className="field"><span>Answer</span><textarea className="input" name="answer" rows={4} required defaultValue={cur?.answer.startsWith("[Add") ? "" : (cur?.answer ?? fix?.answer ?? "")} placeholder={cur?.answer.startsWith("[Add") ? cur.answer : ""} /></label></Form></Modal>
      <Modal open={!!topic} onClose={() => setTopic(null)} title={t ? t.name : "Add off-limits topic"}><Form key={t?.id ?? "new"} action={saveGuard} submit="Save topic" onDone={() => setTopic(null)}><input type="hidden" name="id" value={t?.id ?? ""} />
        <label className="field"><span>Topic</span><input className="input" name="name" required maxLength={80} defaultValue={t?.name} placeholder="Medical advice" /></label>
        <label className="field"><span>Words to look for</span><textarea className="input" name="phrases" rows={4} defaultValue={t?.phrases.join(", ")} placeholder="fever, bukhar, bleed*" /><small>Separate with commas, in every language your customers use. End with * to match longer words: bleed* also finds bleeding.</small></label>
        <fieldset className="flex flex-col gap-2"><legend className="mb-1 font-semibold">What to check</legend><label className="choice font-normal!"><input type="radio" name="checks" value="both" defaultChecked={t?.checks !== "draft"} />What customers ask and what the AI writes</label><label className="choice font-normal!"><input type="radio" name="checks" value="draft" defaultChecked={t?.checks === "draft"} />Only what the AI writes</label></fieldset>
        <label className="field"><span>Reply to the customer</span><textarea className="input" name="reply" rows={3} maxLength={1000} defaultValue={t?.reply} /><small>Sent word for word, then a person takes over. Leave empty to use your usual handover message.</small></label></Form></Modal>
    </Page>
  );
}
