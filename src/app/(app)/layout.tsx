import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { brandVars, Logo } from "@/components/bits";
import { Nav } from "@/components/nav";
import { DeskLock } from "@/components/desk-lock";
import Link from "@/components/link";
import { Live } from "@/components/ui";
import { record, seesChat } from "@/lib/access";
import { agencyHeld, can, getCtx, getUser, workspacesFor } from "@/lib/auth";
import { sql } from "@/lib/db";

export async function generateMetadata(): Promise<Metadata> { const c = await getCtx(); const name = c?.ws.brand_name ?? "Company"; return { title: { default: name, template: `%s · ${name}` }, ...(c && { manifest: `/manifest.webmanifest?w=${c.ws.id}`, appleWebApp: { capable: true, title: c.ws.brand_name }, icons: { apple: `/api/icon/${c.ws.id}/180`, ...(c.ws.logo_file && { icon: `/api/logo/${c.ws.id}?v=${c.ws.logo_file.slice(-8)}` }) } }) }; }
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getUser();
  if (!user) redirect("/login");
  const ctx = await getCtx();
  if (!ctx && !user.is_agency_admin) return <main className="grid min-h-dvh place-items-center p-6 text-center"><div><h1>No workspace available</h1><p className="mt-2 text-muted">You aren&apos;t part of an active workspace. Ask your admin to invite you.</p></div></main>;
  if (!ctx) return <main style={brandVars("#d9480f")}>{children}</main>;
  const { ws } = ctx;
  const [{ n }] = await sql`select count(*)::int as n from conversations v where workspace_id = ${ws.id} and ${seesChat(ctx)} and status = 'open' and (waiting_since is not null or needs_human) and (needs_human or not ai_on or not ${ws.ai_enabled}) and (assignee_id = ${user.id} or assignee_id is null or escalated_at is not null)`;
  const [me] = await sql`select m.available, (select max(a.ends_at) from absences a where a.workspace_id = m.workspace_id and a.user_id = m.user_id and now() between a.starts_at and a.ends_at) as leave from memberships m where workspace_id = ${ws.id} and user_id = ${user.id}`;
  // The brand can see in their own record when company staff came in.
  if (user.is_agency_admin && !me) await record(ctx, "agency", { within: 720 });
  const down = await sql`select label from numbers where workspace_id = ${ws.id} and active and health = 'down'`;
  return (
    <div className="min-h-dvh md:flex" style={brandVars(ws.brand_color)}>
      <Live key={`${ws.id}:${user.id}`} id={`${ws.id}:${user.id}`} />{user.lock_mins && <DeskLock mins={user.lock_mins} />}
      <Nav brand={<span className="flex min-w-0 items-center gap-2.5 text-lg font-bold tracking-tight"><Logo ws={ws} /><span className="truncate">{ws.brand_name}</span></span>} waiting={n} admin={can(ctx.role, "admin")} lead={ctx.leads.length > 0} agency={user.is_agency_admin} workspaces={(await workspacesFor(user)).map((w) => ({ id: w.id, brand_name: w.brand_name }))} current={ws.id} user={user.name} hidden={ws.hidden} desk={!!user.desk} available={me ? me.available : null} leave={me?.leave ?? null} />
      <main id="page" tabIndex={-1} className="min-w-0 flex-1 pb-[var(--bar)] outline-none print:pb-0">{!ws.active && <p className="bg-bad px-4 py-2 font-semibold text-white">This brand is suspended. Messages are not sent or received.</p>}{ctx.held && <p role="status" className="border-b border-line bg-sand px-4 py-2 font-medium">Admins here need sign-in codes. <Link className="link" href="/account#codes">Turn them on</Link> to use settings again.</p>}{!ctx.held && (await agencyHeld(user)) && <p role="status" className="border-b border-line bg-sand px-4 py-2 font-medium">A brand asks its admins for sign-in codes, and you can open every brand. <Link className="link" href="/account#codes">Turn them on</Link> to use Brands again.</p>}{down.length > 0 && <p role="alert" className="bg-bad px-4 py-2 font-semibold text-white">{down.map((d) => d.label).join(", ")} can&apos;t send messages. Open a chat to continue from another number.</p>}{children}</main>
    </div>
  );
}
