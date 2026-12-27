import type { Db } from "./db";

/** Parts of the product a brand may not need. Hiding only changes what people see, so each one says what keeps going. */
export const MODULES = [["pipeline", "Pipeline"], ["bookings", "Bookings"], ["leaderboard", "Leaderboard"], ["broadcasts", "Broadcasts"], ["automation", "Automation"], ["ai", "AI replies"], ["sources", "Where customers come from"]] as const;
export type Module = (typeof MODULES)[number][0];
const n = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`;
/** What carries on behind a hidden page, and where to turn it off. */
export async function stillRunning(db: Db, wsId: string): Promise<Partial<Record<Module, { text: string; to: string }>>> {
  const [r] = await db`select w.auto_create_deal, w.ai_enabled, w.shopify_secret_enc is not null as shop, coalesce((select enabled from games where workspace_id = w.id), false) as game,
      (select count(*)::int from automations where workspace_id = w.id and enabled) as rules, (select count(*)::int from broadcasts where workspace_id = w.id and status in ('scheduled','running')) as casts,
      (select count(*)::int from bookings where workspace_id = w.id and status in ('waiting','confirmed','change') and (at is null or at > now())) as booked
    from workspaces w where w.id = ${wsId}`;
  return {
    ...(r.auto_create_deal && { pipeline: { text: "New customers still get a deal", to: "/settings/business" } }),
    ...((r.booked || r.shop) && { bookings: { text: [r.booked && `${n(r.booked, "booking still sends", "bookings still send")} messages`, r.shop && "Shopify orders are still confirmed"].filter(Boolean).join(". "), to: "/bookings" } }),
    ...(r.game && { leaderboard: { text: "Points are still counted", to: "/leaderboard" } }),
    ...(r.casts && { broadcasts: { text: `${n(r.casts, "broadcast is", "broadcasts are")} still going out`, to: "/broadcasts" } }),
    ...(r.rules && { automation: { text: `${n(r.rules, "rule still replies", "rules still reply")} to customers`, to: "/automation" } }),
    ...(r.ai_enabled && { ai: { text: "AI still answers customers", to: "/ai" } }),
  };
}
