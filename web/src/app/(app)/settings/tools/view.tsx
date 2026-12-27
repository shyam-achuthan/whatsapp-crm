"use client";
import { Plus } from "lucide-react";
import Link from "@/components/link";
import { useState } from "react";
import { checkServer, deleteServer, enableServer, saveServer, saveTool } from "@/app/actions/tools";
import { Form, LocalTime, ModalButton, RunButton, Toggle, useRun } from "@/components/ui";
import type { Tool } from "@/lib/tools";
export interface Server { id: string; name: string; url: string; enabled: boolean; last_ok: boolean | null; last_note: string | null; has_token: boolean }
export interface Call { id: string; tool: string; ok: boolean; error: string | null; ms: number; at: Date; conversation_id: string | null; person: string | null }
const ACCESS = { off: "Off", team: "Team", ai: "Team and AI" };
export function Tools({ servers, tools, calls, ai }: { servers: Server[]; tools: Tool[]; calls: Call[]; ai: boolean }) {
  return <>
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><p className="max-w-[60ch] text-muted">Connect your own systems, such as your shop, orders or bookings, through an MCP server. Your team can use its tools from any chat, and the AI can look things up before it replies.</p>
      <ModalButton className="btn btn-brand" title="Connect a tool server" label={<><Plus size={16} aria-hidden />Connect</>}>{(close) => <ServerForm done={close} />}</ModalButton></div>
    {!ai && servers.length > 0 && <p className="mb-4 rounded-xl border border-[#d8b45f] bg-[#fff5d6] px-4 py-3">Your team can use these tools now. The AI needs a key first. <Link className="link" href="/ai/model">Choose your AI</Link>.</p>}
    <div className="flex flex-col gap-4">
      {servers.map((s) => <Card key={s.id} s={s} tools={tools.filter((t) => t.server_id === s.id)} />)}
      {!servers.length && <p className="card text-muted">Nothing connected yet. You need the address of an MCP server and, usually, an access token. Your shop platform or developer can give you both.</p>}
      {calls.length > 0 && <section className="card"><h2 className="mb-2">Recent use</h2><ul className="divide-y divide-line">{calls.map((c) => <li key={c.id} className="py-2"><strong>{c.tool}</strong> <span className="text-muted">by {c.person ?? "AI"} · <LocalTime at={c.at} /> · {(c.ms / 1000).toFixed(1)} sec</span>{c.conversation_id && <> <Link className="link" href={`/inbox?c=${c.conversation_id}`}>Open chat</Link></>}{!c.ok && <div className="break-words text-bad">{c.error}</div>}</li>)}</ul></section>}
    </div></>;
}
function Card({ s, tools }: { s: Server; tools: Tool[] }) {
  const [run, busy] = useRun();
  return <section className="card"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h2>{s.name}</h2><p className="hint break-all">{s.url}</p>{s.last_ok === false && <p className="font-medium text-bad">Last call failed. {s.last_note}</p>}</div>
    <div className="flex flex-wrap items-center gap-1.5"><Toggle on={s.enabled} disabled={busy} label={`${s.name} is on`} onChange={(v) => run(() => enableServer(s.id, v))} /><RunButton run={() => checkServer(s.id)}>Check</RunButton><ModalButton title={`Edit ${s.name}`} label="Edit">{(close) => <ServerForm s={s} done={close} />}</ModalButton><RunButton className="btn btn-danger" label="Remove connection" confirm={`Remove ${s.name}? Your team and the AI can no longer use its tools.`} run={() => deleteServer(s.id)}>Remove</RunButton></div></div>
    <ul className="mt-3 divide-y divide-line">{tools.map((t) => <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0 flex-1 basis-64"><strong>{t.title}</strong> <span className={`tag ${t.access === "off" ? "" : "bg-ink! text-white"}`}>{ACCESS[t.access]}</span><p className="text-muted">{t.description}</p>
      {t.changed && <p className="font-medium text-bad">The server changed this tool. Check it, then save it again.</p>}{t.access !== "off" && <p className="hint">{t.read_only ? "Looks things up" : "Can change data"}{t.phone_param && ", only for the customer in the chat"}</p>}</div>
      <ModalButton title={t.title} label="Set up">{(close) => <ToolForm t={t} done={close} />}</ModalButton></li>)}{!tools.length && <li className="py-3 text-muted">This server offers no tools.</li>}</ul></section>;
}
function ServerForm({ s, done }: { s?: Server; done: () => void }) {
  return <Form action={saveServer} submit={s ? "Save" : "Connect"} onDone={done}><input type="hidden" name="id" value={s?.id ?? ""} />
    <label className="field"><span>Name</span><input className="input" name="name" required maxLength={60} defaultValue={s?.name} placeholder="Our shop" /></label>
    <label className="field"><span>Server address</span><input className="input" name="url" required defaultValue={s?.url} placeholder="https://shop.example.com/mcp" /><small>An MCP server that uses streamable HTTP.</small></label>
    <label className="field"><span>Access token</span><input className="input" type="password" name="secret" autoComplete="off" placeholder={s?.has_token ? "Saved. Enter a new one to replace it." : "Leave empty if it needs none"} /><small>Stored encrypted. Use one that can do only what your team needs.</small></label>
    <label className="field"><span>Header name (optional)</span><input className="input" name="header" placeholder="Authorization" /><small>Change this only if your server expects something like X-API-Key.</small></label>
    {s?.has_token && <label className="flex items-center gap-2"><input type="checkbox" name="no_token" />Remove the saved token</label>}</Form>;
}
function ToolForm({ t, done }: { t: Tool; done: () => void }) {
  const params = Object.keys(t.input_schema.properties ?? {});
  const [about, setAbout] = useState(t.phone_param ? "customer" : t.same_for_all ? "all" : "");
  return <Form action={saveTool} onDone={done}><input type="hidden" name="id" value={t.id} />
    <label className="field"><span>Who can use it</span><select className="input" name="access" defaultValue={t.access}><option value="off">Nobody</option><option value="team">Your team, from a chat</option><option value="ai">Your team and the AI</option></select></label>
    <label className="flex items-start gap-2"><input type="checkbox" name="read_only" className="mt-1.5" defaultChecked={t.read_only} /><span>It only looks things up<span className="hint block">Leave this off if it can create, change or cancel anything. The AI can&apos;t use those tools, and your team confirms each time.</span></span></label>
    <label className="field"><span>What it returns</span><select className="input" name="about" value={about} onChange={(e) => setAbout(e.target.value)}><option value="">Not sure</option><option value="all">The same for every customer, such as products</option><option value="customer" disabled={!params.length}>One customer&apos;s details, such as their orders</option></select></label>
    {about === "customer" && <><label className="field"><span>Input that takes the customer&apos;s phone number</span><select className="input" name="phone_param" required defaultValue={t.phone_param ?? params.find((p) => /phone|mobile|whatsapp/i.test(p)) ?? ""}><option value="" disabled>Choose an input</option>{params.map((p) => <option key={p}>{p}</option>)}</select><small>We always fill this in with the number the customer is writing from. Nobody can look up someone else.</small></label>
      <label className="field"><span>Phone number format</span><select className="input" name="phone_format" defaultValue={t.phone_plus ? "plus" : "digits"}><option value="digits">919800000001</option><option value="plus">+919800000001</option></select></label></>}
  </Form>;
}
