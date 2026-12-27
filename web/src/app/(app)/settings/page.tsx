import { requireCtx } from "@/lib/auth";
import { Branding } from "./branding";
export const metadata = { title: "Branding" };
export default async function P() {
  const { ws, user } = await requireCtx("admin");
  return <Branding agency={user.is_agency_admin} ws={{ id: ws.id, brand_name: ws.brand_name, brand_color: ws.brand_color, logo_file: ws.logo_file, domain: ws.domain, slug: ws.slug }} />;
}
