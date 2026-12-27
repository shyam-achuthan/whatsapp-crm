import type { Metadata } from "next";
import { choosePassword } from "@/app/actions/auth";
import { brandVars, Logo } from "@/components/bits";
import { Form } from "@/components/ui";
import { sql } from "@/lib/db";
import { readReset } from "@/lib/reset";

export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };
export default async function Reset({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, r = await readReset(token);
  if (!r) return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1>This link no longer works</h1><p className="mt-2 text-muted">It lasts one hour and works once. Ask your admin for a new one.</p></div></main>;
  const [w] = r.workspace_id ? await sql`select id, brand_name, brand_color, logo_file from workspaces where id = ${r.workspace_id}` : [];
  return (
    <main className="grid min-h-dvh place-items-center p-4" style={brandVars(w?.brand_color ?? "#d9480f")}><div className="arrive w-full max-w-sm">
      <div className="mb-6 flex items-center gap-3">{w && <Logo ws={w as any} size={44} />}<div><h1>Choose a new password</h1><p className="text-muted">For {r.name}</p></div></div>
      <div className="card"><Form action={choosePassword} submit="Save and sign in" submitClass="btn btn-brand w-full">
        <input type="hidden" name="token" value={token} />
        {r.agency && <p>After this you can open <strong>every brand</strong>.</p>}
        <label className="field"><span>Email</span><input className="input" value={r.email} readOnly autoComplete="username" /></label>
        <label className="field"><span>New password</span><input className="input" name="password" type="password" required minLength={10} autoComplete="new-password" autoFocus /><small>At least 10 characters. Your other devices are signed out.</small></label>
      </Form></div></div></main>
  );
}
