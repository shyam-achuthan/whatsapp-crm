import { addWebhook, createApiKey, deleteApiKey, deleteWebhook } from "@/app/actions/settings";
import { CreateSecret, LocalTime, RunButton } from "@/components/ui";
import { requireCtx } from "@/lib/auth";
import { sql } from "@/lib/db";
export const metadata = { title: "Developers" };
const made = (x: { maker?: string | null; gone?: boolean }) => x.maker && <span className="block">Made by {x.maker}{x.gone && ", who isn't on this team"}</span>;
export default async function P() {
  const { ws } = await requireCtx("admin");
  const keys = await sql`select k.*, u.name as maker, m.user_id is null as gone from api_keys k left join users u on u.id = k.made_by left join memberships m on m.user_id = k.made_by and m.workspace_id = k.workspace_id where k.workspace_id = ${ws.id} order by k.created_at`;
  const hooks = await sql`select h.id, h.url, h.last_status, h.last_at, u.name as maker, m.user_id is null as gone from webhook_endpoints h left join users u on u.id = h.made_by left join memberships m on m.user_id = h.made_by and m.workspace_id = h.workspace_id where h.workspace_id = ${ws.id}`;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="card"><h2 className="mb-1">API keys</h2><p className="hint mb-3">For n8n, website forms and other tools. See docs/API.md.</p><ul className="mb-4 divide-y divide-line">{keys.map((k) => <li key={k.id} className="flex items-center justify-between gap-3 py-2"><div><strong>{k.name}</strong> <code>…{k.hint}</code><div className="hint">{k.last_used_at ? <>Last used <LocalTime at={k.last_used_at} mode="full" /></> : "Never used"}{made(k)}</div></div><RunButton className="btn btn-danger" label="Delete key" confirm="Tools using this key will stop working." run={deleteApiKey.bind(null, k.id)}>Delete</RunButton></li>)}</ul>
        <CreateSecret action={createApiKey} submit="Create key" label="API key" note="Copy it now. It won't be shown again."><label className="field"><span>Name</span><input className="input" name="name" required placeholder="n8n" /></label></CreateSecret></section>
      <section className="card"><h2 className="mb-1">Webhooks</h2><p className="hint mb-3">We post new messages, new contacts, handovers and deal moves to these URLs.</p><ul className="mb-4 divide-y divide-line">{hooks.map((h) => <li key={h.id} className="flex items-center justify-between gap-3 py-2"><div className="min-w-0"><span className="break-all">{h.url}</span><div className="hint">{h.last_at ? <>Last result: {h.last_status}, <LocalTime at={h.last_at} mode="full" /></> : "Nothing sent yet"}{made(h)}</div></div><RunButton className="btn btn-danger" label="Delete webhook" confirm="Events will stop going to this URL." run={deleteWebhook.bind(null, h.id)}>Delete</RunButton></li>)}</ul>
        <CreateSecret action={addWebhook} submit="Add webhook" label="Signing secret" note="Use it to check the x-crm-signature header. It won't be shown again."><label className="field"><span>URL</span><input className="input" type="url" name="url" required placeholder="https://n8n.example.com/webhook/crm" /></label></CreateSecret></section>
    </div>
  );
}
