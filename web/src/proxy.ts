import { NextResponse, type NextRequest } from "next/server";

/**
 * Only scripts this app put on the page may run, so text from a customer or a colleague can never act as someone else.
 * Next.js reads the nonce from the request header and adds it to its own scripts. Styles stay open, because the pages set sizes and brand colours in place.
 */
export function proxy(req: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64"), dev = process.env.NODE_ENV === "development";
  const policy = [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:", "media-src 'self' blob:", "worker-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("content-security-policy", policy);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", policy);
  return res;
}
// Files and the API set their own headers. Button presses don't load a page, and may carry a large upload.
export const config = { matcher: [{ source: "/((?!api/|_next/static|sw.js|manifest.webmanifest).*)", missing: [{ type: "header", key: "next-action" }, { type: "header", key: "next-router-prefetch" }] }] };
