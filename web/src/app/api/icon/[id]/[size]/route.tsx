import { ImageResponse } from "next/og";
import { sql } from "@/lib/db";
import { loadFile } from "@/lib/storage";
import { onColor } from "@/lib/util";
export async function GET(_: Request, { params }: { params: Promise<{ id: string; size: string }> }) {
  const { id, size } = await params, px = Number(size);
  const [w] = /^[0-9a-f-]{36}$/.test(id) && [180, 192, 512].includes(px) ? await sql`select brand_name, brand_color, logo_file from workspaces where id = ${id} and active` : [];
  if (!w) return new Response("Not found", { status: 404 });
  const file = w.logo_file ? Buffer.from(await loadFile(w.logo_file).catch(() => new Uint8Array())) : null;
  const mime = file?.subarray(0, 4).toString("hex") === "89504e47" ? "image/png" : file?.subarray(0, 2).toString("hex") === "ffd8" ? "image/jpeg" : null;
  // Kept inside the middle 60%, so round and square phone icons both fit.
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: mime ? "#ffffff" : w.brand_color, color: onColor(w.brand_color), fontSize: px * 0.5, fontWeight: 700 }}>
    {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
    {mime ? <img src={`data:${mime};base64,${file!.toString("base64")}`} width={px * 0.6} height={px * 0.6} style={{ objectFit: "contain" }} /> : (w.brand_name[0] ?? "C").toUpperCase()}</div>, { width: px, height: px, headers: { "cache-control": "public, max-age=604800" } });
}
