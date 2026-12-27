import type { NextConfig } from "next";
const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  experimental: { serverActions: { bodySizeLimit: "17mb" } },
  // Bookmarks and old phone alerts still point at the address from before the rename.
  async redirects() { return [{ source: "/agency/:path*", destination: "/company/:path*", permanent: false }]; },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Frame-Options", value: "DENY" }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "same-origin" },
    ] }];
  },
};
export default config;
