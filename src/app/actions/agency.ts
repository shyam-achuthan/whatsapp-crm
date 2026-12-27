"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { guard, str, uuid, type Result } from "@/lib/action";
import { readCap } from "@/lib/agency";
import { requireAgency } from "@/lib/auth";
import { retryMedia } from "@/lib/queue";
import { sql } from "@/lib/db";
import { thisMonth } from "@/lib/game";
import { MODULES } from "@/lib/modules";
import { UserError } from "@/lib/outbound";
import { agencyLink, agencyReset } from "@/lib/reset";
import { buildReport, monthName } from "@/lib/report";
import { closeClient } from "@/lib/takeout";
import { alertAdmins } from "@/lib/routing";

export async function saveAiCap(_: Result, f: FormData) {
  await requireAgency();
  return guard(async () => {
    const cap = readCap(str(f, "cap"));
    await sql`update workspaces set ai_cap = ${cap}, ai_cap_alerted = null where id = ${uuid(str(f, "id"))}`;
    return { ok: cap ? "AI limit saved" : "AI limit removed" };
  });
}
const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/);
async function share(id: string, month: string, note: string, by: string) {
  const [w] = await sql`select id, timezone from workspaces where id = ${uuid(id)}`;
  if (!w) throw new UserError("That brand no longer exists.");
  if (month >= thisMonth(w.timezone)) throw new UserError("Wait until the month is over, so the numbers are final.");
  const data = await buildReport(sql, w.id, w.timezone, month);
  await sql`insert into client_reports (workspace_id, month, data, note, published_by) values (${w.id}, ${month}, ${sql.json(data as any)}, ${note.slice(0, 4000)}, ${by})
    on conflict (workspace_id, month) do update set data = excluded.data, note = excluded.note, published_at = now(), published_by = excluded.published_by`;
  await alertAdmins(sql, w.id, `Your ${monthName(month)} report is ready`);
}
export async function publishReport(_: Result, f: FormData) {
  const u = await requireAgency();
  return guard(async () => { await share(str(f, "id"), Month.parse(str(f, "month")), str(f, "note"), u.id); return { ok: "Shared with the brand's admins" }; });
}
/** One brand's note can never reach another: each is read by that brand's own ID. */
export async function publishReports(_: Result, f: FormData) {
  const u = await requireAgency();
  return guard(async () => {
    const month = Month.parse(str(f, "month")), ids = [...new Set(f.getAll("id").map((x) => uuid(String(x))))];
    if (!ids.length) throw new UserError("Choose at least one brand.");
    for (const id of ids) await share(id, month, str(f, `note.${id}`), u.id);
    return { ok: ids.length === 1 ? "Shared with the brand's admins" : `Shared ${ids.length} reports, each with that brand's admins` };
  });
}
export async function withdrawReport(id: string, month: string) {
  await requireAgency();
  return guard(async () => { await sql`delete from client_reports where workspace_id = ${uuid(id)} and month = ${month}`; return { ok: "Report withdrawn" }; });
}
export async function saveModules(_: Result, f: FormData) {
  await requireAgency();
  return guard(async () => {
    const shown = new Set(f.getAll("show").map(String));
    await sql`update workspaces set hidden = ${MODULES.map(([k]) => k as string).filter((k) => !shown.has(k))} where id = ${uuid(str(f, "id"))}`;
    return { ok: "Saved. Their menu changes straight away." };
  });
}
export async function retryIncoming() {
  await requireAgency();
  return guard(async () => { const r = await sql`update jobs set status = 'pending', attempts = 0, run_at = now(), locked_at = null where status = 'failed' and kind = 'wa_change' returning id`; return { ok: `Trying ${r.length + (await retryMedia(sql))} again` }; });
}
/** Company admins can open every brand, so only another one can add or remove them, and one always stays. */
export async function addAgencyAdmin(_: Result, f: FormData) {
  const me = await requireAgency();
  return guard(async () => { const r = await agencyLink(str(f, "email"), me.id); return { ok: "Link created", data: r.path }; });
}
export async function resetPassword(_: Result, f: FormData) {
  const me = await requireAgency();
  return guard(async () => {
    const lock = f.get("lock") === "on", r = await agencyReset(uuid(str(f, "user")), me, lock);
    return { ok: lock ? `Link created. ${r.name} is signed out` : "Link created", data: r.path };
  });
}
export async function removeAgencyAdmin(id: string) {
  const me = await requireAgency();
  return guard(async () => {
    if (uuid(id) === me.id) throw new UserError("Ask another company admin to remove you.");
    return sql.begin(async (tx) => {
      const now = await tx`select id from users where is_agency_admin order by id for update`;
      if (!now.some((u) => u.id === me.id)) throw new UserError("You aren't a company admin any more.");
      const [u] = await tx`update users set is_agency_admin = false where id = ${id} and is_agency_admin returning name`;
      if (!u) throw new UserError("They aren't a company admin any more.");
      // Signed out everywhere, so access to other brands ends now. Brands they belong to stay open to them.
      await tx`delete from sessions where user_id = ${id}`;
      return { ok: `${u.name} is signed out and only keeps the brands they belong to` };
    }) as Promise<Result>;
  });
}
/** For good. The page offers the full export first. */
export async function deleteClient(_: Result, f: FormData) {
  await requireAgency();
  const r = await guard(async () => { const name = await closeClient(uuid(str(f, "id")), str(f, "name")); return { ok: `${name} was deleted` }; });
  if (r?.ok) redirect("/company");
  return r;
}
