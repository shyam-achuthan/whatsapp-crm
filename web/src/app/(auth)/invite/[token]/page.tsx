import { acceptInvite } from "@/app/actions/auth";
import { brandVars, Logo } from "@/components/bits";
import { Form } from "@/components/ui";
import { sha256 } from "@/lib/crypto";
import { sql } from "@/lib/db";

export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [i] = await sql`select i.email, i.role, w.id, w.brand_name, w.brand_color, w.logo_file, exists(select 1 from users u where u.email = i.email) as known
    from invites i join workspaces w on w.id = i.workspace_id where token_hash = ${sha256(token)} and accepted_at is null and expires_at > now()`;
  if (!i) return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1>This invite no longer works</h1><p className="mt-2 text-muted">It has expired or was already used. Ask your admin for a new link.</p></div></main>;
  return (
    <main className="grid min-h-dvh place-items-center p-4" style={brandVars(i.brand_color)}><div className="arrive w-full max-w-sm">
      <div className="mb-6 flex items-center gap-3"><Logo ws={i as any} size={44} /><h1>Join {i.brand_name}</h1></div>
      <div className="card"><Form action={acceptInvite} submit="Join the team" submitClass="btn btn-brand w-full">
        <input type="hidden" name="token" value={token} />
        <label className="field"><span>Email</span><input className="input" value={i.email} readOnly autoComplete="username" /></label>
        {!i.known && <label className="field"><span>Your name</span><input className="input" name="name" required autoComplete="name" /></label>}
        <label className="field"><span>{i.known ? "Your current password" : "Choose a password"}</span><input className="input" name="password" type="password" required minLength={i.known ? undefined : 10} autoComplete={i.known ? "current-password" : "new-password"} />{!i.known && <small>At least 10 characters.</small>}</label>
      </Form></div></div></main>
  );
}
