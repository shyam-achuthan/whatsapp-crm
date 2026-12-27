import { Page } from "@/components/bits";
import { Tabs } from "@/components/nav";
import { requireCtx } from "@/lib/auth";
export default async function L({ children }: { children: React.ReactNode }) {
  await requireCtx("admin");
  return <Page title="Settings"><Tabs items={[["/settings", "Branding"], ["/settings/whatsapp", "WhatsApp"], ["/settings/templates", "Templates"], ["/settings/team", "Team"], ["/settings/groups", "Groups"], ["/settings/access", "Access"], ["/settings/bookings", "Bookings"], ["/settings/tools", "Tools"], ["/settings/business", "Business"], ["/settings/developers", "Developers"]]} />{children}</Page>;
}
