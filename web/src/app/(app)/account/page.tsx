import { saveMorning } from "@/app/actions/push";
import { changePassword } from "@/app/actions/auth";
import { Page } from "@/components/bits";
import { DeviceAlerts, DeviceList } from "@/components/alerts";
import { LeavePlanner, type Leave } from "@/components/desk";
import { Form } from "@/components/ui";
import { PIN_TRIES } from "@/lib/desks";
import { setPin } from "@/app/actions/desks";
import { getCtx, getUser } from "@/lib/auth";
import { Codes, Sessions } from "@/components/security";
import { sessionHash } from "@/lib/auth";
import { sql } from "@/lib/db";
export const metadata = { title: "Your account" };
export default async function Account() {
  const u = await getUser(), ctx = await getCtx();
  const people = ctx ? await sql<{ id: string; name: string }[]>`select u.id, u.name from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ctx.ws.id} order by u.name` : [];
  const member = people.some((p) => p.id === u?.id);
  const leave = member ? await sql<Leave[]>`select a.id, u.name, c.name as cover, a.starts_at, a.ends_at from absences a join users u on u.id = a.user_id left join users c on c.id = a.cover_id where a.workspace_id = ${ctx!.ws.id} and a.user_id = ${u!.id} and a.ends_at > now() order by a.starts_at` : [];
  const devices = await sql<{ id: string; label: string; created_at: Date }[]>`select id, label, created_at from push_devices where user_id = ${u!.id} order by created_at desc`;
  const [pin] = ctx && member ? await sql`select role, morning, pin_hash is not null as set, pin_fails >= ${PIN_TRIES} as locked from memberships where workspace_id = ${ctx.ws.id} and user_id = ${u!.id}` : [];
  const [me] = await sql`select totp_at, cardinality(spare_codes)::int as left from users where id = ${u!.id}`;
  const sessions = u!.pin ? [] : await sql<{ id: string; device: string; created_at: Date; seen_at: Date; here: boolean }[]>`select id, device, created_at, seen_at, token_hash = ${await sessionHash()} as here from sessions where user_id = ${u!.id} and expires_at > now() order by token_hash = ${await sessionHash()} desc, seen_at desc limit 20`;
  return <Page title="Your account" intro={u?.email}><div className="grid items-start gap-6 lg:grid-cols-2">
    {member && <section className="card"><h2 className="mb-1">Your leave</h2><p className="hint mb-4">Colleagues get your chats while you&apos;re away. Your customers come back to you afterwards.</p><LeavePlanner leave={leave} people={people} self={u!.id} /></section>}
    <section className="card"><h2 className="mb-1">Alerts</h2><p className="hint mb-4">Get a sound and a message when a customer is passed to you or a reply is due, even when this app is closed.</p>{u?.desk ? <p>This is a shared screen. Turn on alerts on your own phone instead.</p> : <DeviceAlerts />}<DeviceList devices={devices} />{pin && pin.role !== "agent" && !u?.desk && <Form action={saveMorning} submit="Save" submitClass="btn" className="mt-5 flex flex-col items-start gap-3 border-t border-line pt-4"><label className="flex items-start gap-2"><input type="checkbox" name="morning" className="mt-1.5" defaultChecked={pin.morning} /><span>One alert each morning<span className="hint block">Who is still waiting, deals without a next step, and how yesterday went. It comes at 9:00 to devices with alerts on.</span></span></label></Form>}</section>
    {pin?.role === "agent" && <section className="card"><h2 className="mb-1">PIN for shared screens</h2><p className="hint mb-4">{pin.locked ? "Your PIN is locked after too many wrong tries. Set a new one here." : pin.set ? "Your PIN is set. It only works on screens your admin has set up." : "Sign in quickly at the counter or reception. It only works on screens your admin has set up."}</p><Form action={setPin} submit={pin.set ? "Change PIN" : "Set PIN"} reset>
      <label className="field"><span>Your password</span><input className="input" type="password" name="password" required autoComplete="current-password" /></label>
      <label className="field"><span>New 4-digit PIN</span><input className="input max-w-40" type="password" name="pin" required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" /></label></Form></section>}
    {!u!.pin && <section className="card scroll-mt-6" id="codes"><h2 className="mb-1">Sign-in codes</h2><p className="hint mb-4">A code from your phone as well as your password, so a stolen password isn&apos;t enough.</p><Codes on={me.totp_at} left={me.left} /></section>}
    {!u!.pin && <section className="card"><h2 className="mb-1">Where you&apos;re signed in</h2><p className="hint mb-4">Sign out anything you don&apos;t recognise, then change your password.</p><Sessions list={sessions} /></section>}
    {!u!.pin && <section className="card"><h2 className="mb-4">Change password</h2><Form action={changePassword} submit="Change password" reset>
    <label className="field"><span>Current password</span><input className="input" type="password" name="current" required autoComplete="current-password" /></label>
    <label className="field"><span>New password</span><input className="input" type="password" name="next" required minLength={10} autoComplete="new-password" /><small>At least 10 characters.</small></label></Form></section>}</div></Page>;
}
