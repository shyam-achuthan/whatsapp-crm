import { seesChat } from "@/lib/access";
import { appRoute } from "@/lib/app-api";
import { can, extendApp, workspacesFor } from "@/lib/auth";
import { sql } from "@/lib/db";
import { LOST_REASONS } from "@/lib/deals";
import { fcmAccount } from "@/lib/fcm";
import { isAvailable, isOnline } from "@/lib/routing";

const pushReady = () => { try { return !!fcmAccount(); } catch { return false; } };
/** Everything the app needs once: who this is, their brand, colleagues, saved replies and templates. */
export const GET = appRoute(async (ctx) => {
  const { user, ws, role } = ctx;
  await extendApp();
  const [brands, [me], team, groups, numbers, templates, quick, stages, [n]] = await Promise.all([
    workspacesFor(user),
    sql`select available from memberships where workspace_id = ${ws.id} and user_id = ${user.id}`,
    sql`select u.id, u.name, ${isAvailable(sql)} as available, ${isOnline(sql)} as online from memberships m join users u on u.id = m.user_id where m.workspace_id = ${ws.id} order by u.name`,
    sql`select id, name from teams where workspace_id = ${ws.id} order by is_default desc, name`,
    sql`select id, label, health from numbers where workspace_id = ${ws.id} and active order by is_default desc, label`,
    // A template that opens with a file needs one saved for it, because the app doesn't ask for it.
    sql`select id, name, language, category, body, variable_count, header from templates where workspace_id = ${ws.id} and status = 'APPROVED' and (supported or (header is not null and file is not null)) order by name`,
    sql`select id, shortcut, body, case when file is not null then file_name end as file from quick_replies where workspace_id = ${ws.id} order by shortcut`,
    sql`select id, name, kind from stages where workspace_id = ${ws.id} order by position`,
    sql`select count(*) filter (where v.assignee_id = ${user.id} and v.unread > 0)::int as unread, count(*) filter (where v.waiting_since is not null and (v.needs_human or not v.ai_on or not ${ws.ai_enabled}))::int as waiting from conversations v where v.workspace_id = ${ws.id} and v.status = 'open' and ${seesChat(ctx)}`,
  ]);
  return {
    user: { id: user.id, name: user.name, email: user.email }, role, admin: can(role, "admin"), /** null: a company admin who isn't in this brand's team. */ available: me?.available ?? null, push: pushReady(),
    brand: { id: ws.id, name: ws.brand_name, color: ws.brand_color, logo: ws.logo_file ? `/api/logo/${ws.id}` : null, ai: ws.ai_enabled, reasons: ws.reasons, currency: ws.currency, hidden: ws.hidden, stages, lost_reasons: LOST_REASONS },
    brands: brands.map((b) => ({ id: b.id, name: b.brand_name })), team, groups, numbers, templates, quick, unread: n.unread, waiting: n.waiting,
  };
});
