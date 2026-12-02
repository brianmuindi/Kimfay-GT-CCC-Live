import type { NextConfig } from "next";

// The Laravel API runs separately; the browser only ever talks to this app, which forwards /api.
const API = process.env.CCC_API_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/api/:path*` }];
  },
  // the 80/20 page was /key-outlets until 18 Nov 2026: keep old bookmarks working
  async redirects() {
    return [{ source: "/key-outlets", destination: "/secondary-outlets", permanent: false }];
  },
  experimental: { proxyTimeout: 300_000 },
};

export default nextConfig;
