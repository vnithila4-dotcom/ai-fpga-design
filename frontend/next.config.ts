import type { NextConfig } from "next";
import path from "path";

const backendUrl = (process.env.STUDIO_API_URL || "http://127.0.0.1:8787").replace(/\/+$/, "");
const nextConfig: NextConfig = {
  reactStrictMode: false,
  agentRules: false as any,
  turbopack: { root: path.resolve(__dirname) },
  // Agent runs can go quiet while the AI provider or a hardware tool is working.
  experimental: { proxyTimeout: 360_000 },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backendUrl}/api/:path*` }];
  },
};

export default nextConfig;
