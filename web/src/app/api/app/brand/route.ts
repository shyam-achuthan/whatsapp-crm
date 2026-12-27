import { brandForHost } from "@/lib/auth";
import { answer } from "@/lib/app-api";

/** Name, colour and logo for the sign-in screen, before anyone has signed in. The website's own sign-in page shows the same. */
export const GET = () => answer(async () => {
  const b = await brandForHost();
  return { name: b?.brand_name ?? null, color: b?.brand_color ?? null, logo: b?.logo_file ? `/api/logo/${b.id}` : null };
});
