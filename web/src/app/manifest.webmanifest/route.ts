import { sql } from "@/lib/db";
/** Lets people install the brand's branded app on a phone. Only shows what the sign-in page already does. */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("w") ?? "";
  const [w] = /^[0-9a-f-]{36}$/.test(id) ? await sql`select id, brand_name, brand_color, logo_file from workspaces where id = ${id} and active` : [];
  if (!w) return new Response("Not found", { status: 404 });
  const v = w.logo_file?.slice(-8) ?? w.brand_color.slice(1);
  return Response.json({
    id: "/", name: w.brand_name, short_name: w.brand_name.slice(0, 12), start_url: "/dashboard", scope: "/", display: "standalone", background_color: "#fbf8f2", theme_color: "#f3ede2",
    icons: [192, 512].flatMap((s) => ["any", "maskable"].map((purpose) => ({ src: `/api/icon/${w.id}/${s}?v=${v}`, sizes: `${s}x${s}`, type: "image/png", purpose }))),
    shortcuts: [{ name: "Inbox", url: "/inbox?f=mine" }],
  }, { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" } });
}
