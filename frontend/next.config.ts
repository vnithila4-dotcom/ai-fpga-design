import type { NextConfig } from "next";
import path from "path";
const nextConfig: NextConfig = { reactStrictMode: false, agentRules: false as any, turbopack: { root: path.resolve(__dirname) } };
export default nextConfig;
