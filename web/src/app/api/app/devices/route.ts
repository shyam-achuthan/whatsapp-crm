import { z } from "zod";
import { appRoute, readJson } from "@/lib/app-api";
import { sessionHash } from "@/lib/auth";
import { sql } from "@/lib/db";

/** Turns alerts on for this phone. The address comes from Firebase and may change, so the app sends it on every start. */
export const POST = appRoute(async ({ user }, req) => {
  const b = z.object({ token: z.string().regex(/^[\w:.-]{20,1000}$/, "This phone's alert address isn't valid."), label: z.string().max(60).default("Phone app") }).parse(await readJson(req)), hash = await sessionHash();
  await sql.begin(async (tx) => {
    // One sign-in is one phone, so an older address of it is no longer used.
    await tx`delete from push_devices where session_id = (select id from sessions where token_hash = ${hash}) and endpoint <> ${b.token}`;
    await tx`insert into push_devices (user_id, endpoint, p256dh, auth, label, kind, session_id) select ${user.id}, ${b.token}, '', '', ${b.label}, 'app', id from sessions where token_hash = ${hash}
      on conflict (endpoint) do update set user_id = excluded.user_id, label = excluded.label, kind = 'app', session_id = excluded.session_id`;
  });
  return { ok: "Alerts are on for this phone" };
});
export const DELETE = appRoute(async () => { await sql`delete from push_devices where session_id = (select id from sessions where token_hash = ${await sessionHash()})`; return { ok: "Alerts are off for this phone" }; });
