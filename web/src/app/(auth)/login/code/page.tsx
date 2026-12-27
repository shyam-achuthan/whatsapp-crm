import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { loginCode } from "@/app/actions/auth";
import { brandVars, Logo } from "@/components/bits";
import { Form } from "@/components/ui";
import { brandForHost, halfway } from "@/lib/auth";

export const metadata: Metadata = { title: "Sign-in code" };
export default async function Code() {
  const h = await halfway();
  if (!h) redirect("/login");
  const b = await brandForHost();
  return (
    <main className="grid min-h-dvh place-items-center p-4" style={brandVars(b?.brand_color ?? "#d9480f")}>
      <div className="arrive w-full max-w-sm">
        <div className="mb-6 flex items-center gap-3">{b && <Logo ws={b} size={44} />}<div><h1>Your sign-in code</h1><p className="text-muted">Hello {h.name.split(" ")[0]}</p></div></div>
        <div className="card"><Form action={loginCode} submit="Continue" submitClass="btn btn-brand w-full">
          <label className="field"><span>6-digit code</span><input className="input text-xl! tracking-[.2em] tabular-nums" name="code" required autoFocus autoComplete="one-time-code" maxLength={12} /><small>Open your authenticator app. No phone with you? Use one of your spare codes.</small></label>
        </Form></div>
        <p className="mt-4"><a className="link" href="/login">Use another account</a></p>
        <p className="hint mt-2">Lost both? Ask your admin for a password link. It also turns codes off.</p>
      </div>
    </main>
  );
}
