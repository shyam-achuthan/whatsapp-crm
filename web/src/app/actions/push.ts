"use server";
import { z } from "zod";
import { act, uuid, type Result } from "@/lib/action";
import { sql } from "@/lib/db";
import { UserError } from "@/lib/outbound";
import { isPushService, pushAlert, vapid } from "@/lib/push";

export async function pushKey() { return act("agent", async () => ({ data: (await vapid()).publicKey })); }
export async function addDevice(raw: unknown, label: string) {
  return act("agent", async ({ user }) => {
    if (user.desk) throw new UserError("This is a shared screen, so your alerts would show to everyone. Turn them on on your own phone.");
    const b64 = z.string().regex(/^[\w-]+=*$/).max(200);
    const s = z.object({ endpoint: z.string().max(2000).refine(isPushService, "This browser's alert service isn't supported."), keys: z.object({ p256dh: b64, auth: b64 }) }).parse(raw);
    await sql`insert into push_devices (user_id, endpoint, p256dh, auth, label) values (${user.id}, ${s.endpoint}, ${s.keys.p256dh}, ${s.keys.auth}, ${String(label).slice(0, 60)})
      on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label`;
    await sql`delete from push_devices where user_id = ${user.id} and id not in (select id from push_devices where user_id = ${user.id} order by created_at desc limit 10)`;
    return { ok: "Alerts are on for this device" };
  });
}
export async function dropDevice(by: { id?: string; endpoint?: string }) {
  return act("agent", async ({ user }) => { await sql`delete from push_devices where user_id = ${user.id} and ${by.id ? sql`id = ${uuid(by.id)}` : sql`endpoint = ${String(by.endpoint)}`}`; return { ok: "Alerts are off for that device" }; });
}
export async function testPush() {
  return act("agent", async ({ ws, user }) => {
    if (!(await pushAlert({ workspaceId: ws.id, users: [user.id], text: "Alerts are working on this device", test: true }))) throw new UserError("No device received the test. Turn alerts on again on the device.");
    return { ok: "Test sent" };
  });
}
/** The once-a-day alert for whoever runs the business. */
export async function saveMorning(_: Result, f: FormData) {
  return act("admin", async ({ ws, user }) => { const on = f.get("morning") === "on"; await sql`update memberships set morning = ${on} where workspace_id = ${ws.id} and user_id = ${user.id}`; return { ok: on ? "You'll hear at 9:00 each morning" : "The morning alert is off" }; });
}
