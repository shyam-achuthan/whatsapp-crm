"use client";
import { useState } from "react";
import { saveWhatsApp } from "@/app/actions/settings";
import { CopyField, Form } from "@/components/ui";
export function WhatsApp(p: { mode: string; waba: string; hasToken: boolean; hasSecret: boolean; verify: string; callback: string; made: { contacts: number; people: string[]; answers: number } | null }) {
  const [mode, setMode] = useState(p.mode);
  const saved = "Saved. Enter a new value to replace it.";
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
      <div className="card"><Form action={saveWhatsApp} submit={mode === "cloud" ? "Test and connect" : "Use simulator"}>
        <fieldset className="flex flex-col gap-2"><legend className="sr-only">Connection</legend>
          {[["simulator", "Simulator", "Try everything with pretend customers. No real messages are sent."], ["cloud", "WhatsApp Cloud API", p.mode === "cloud" ? "Connected." : "Send and receive real messages through Meta."]].map(([v, l, d]) => <label key={v} className={`flex gap-3 rounded-lg border p-3 ${mode === v ? "border-brand bg-sand/60" : "border-line"}`}><input type="radio" name="wa_mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="mt-1.5" /><span><strong>{l}</strong><span className="block text-muted">{d}</span></span></label>)}</fieldset>
        {mode === "cloud" && <>
          <label className="field"><span>WhatsApp Business Account ID</span><input className="input" name="waba_id" required inputMode="numeric" defaultValue={p.waba} /><small>All phone numbers in this account are connected together.</small></label>
          <label className="field"><span>Permanent access token</span><input className="input" type="password" name="token" autoComplete="off" required={!p.hasToken} placeholder={p.hasToken ? saved : ""} /><small>Create it for a system user with the whatsapp_business_messaging and whatsapp_business_management permissions.</small></label>
          <label className="field"><span>App secret</span><input className="input" type="password" name="app_secret" autoComplete="off" required={!p.hasSecret} placeholder={p.hasSecret ? saved : ""} /><small>Meta app → App settings → Basic. Used to check that webhooks really come from Meta.</small></label>
          {p.made && (p.made.contacts > 0 || p.made.people.length > 0 || p.made.answers > 0) && <label className="flex items-start gap-3 rounded-lg bg-sand p-3"><input type="checkbox" name="clean" defaultChecked className="mt-1.5" /><span><strong>Clear out practice data first</strong><span className="block text-muted">Deletes {[p.made.contacts && `${p.made.contacts} practice ${p.made.contacts === 1 ? "customer" : "customers"} with their chats and deals`, p.made.answers && `${p.made.answers} sample answers`].filter(Boolean).join(" and ") || "nothing"}{p.made.people.length > 0 && `, and removes ${p.made.people.join(", ")} from your team`}. Contacts you added or imported stay. This can't be undone.{p.made.people.length > 0 && " If you leave it off, real customers may be sent to people who don't exist."}</span></span></label>}</>}
      </Form></div>
      <div className="card flex flex-col gap-4"><h2>Webhook setup in Meta</h2><p className="text-muted">In your Meta app, open WhatsApp → Configuration, paste these two values, then subscribe to the <strong>messages</strong> field.</p><CopyField label="Callback URL" value={p.callback} /><CopyField label="Verify token" value={p.verify} />{!p.callback.startsWith("https://") && <p className="font-medium text-bad">Meta only accepts https addresses. Set up a domain first; see the README.</p>}</div>
    </div>
  );
}
