import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { login } from "@/app/actions/auth";
import { brandVars, Logo } from "@/components/bits";
import { Form } from "@/components/ui";
import { brandForHost, currentDesk, getUser } from "@/lib/auth";

type P = { searchParams: Promise<{ w?: string; password?: string }> };
export async function generateMetadata({ searchParams }: P): Promise<Metadata> { const b = await brandForHost((await searchParams).w); return { title: `Sign in${b ? ` · ${b.brand_name}` : ""}` }; }
export default async function Login({ searchParams }: P) {
  if (await getUser()) redirect("/inbox");
  const q = await searchParams, desk = await currentDesk();
  if (desk && !q.password) redirect("/desk");
  const b = await brandForHost(q.w);
  return (
    <main className="grid min-h-dvh place-items-center p-4" style={brandVars(b?.brand_color ?? "#d9480f")}>
      <div className="arrive w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">{b && <Logo ws={b} size={44} />}<div><h1>{b ? b.brand_name : "Sign in"}</h1>{b && <p className="text-muted">Sign in to continue</p>}</div></div>
        <div className="card"><Form action={login} submit="Sign in" submitClass="btn btn-brand w-full">
          <input type="hidden" name="workspace" value={b?.id ?? ""} />
          <label className="field"><span>Email</span><input className="input" name="email" type="email" autoComplete="username" required autoFocus /></label>
          <label className="field"><span>Password</span><input className="input" name="password" type="password" autoComplete="current-password" required /></label>
        </Form></div>
        {desk && <a className="link mt-4 inline-block" href="/desk">Back to {desk.name}</a>}
        <p className="hint mt-4">Forgot your password? Ask your admin for a password link.</p>
      </div>
    </main>
  );
}
