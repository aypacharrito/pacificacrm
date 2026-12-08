import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: {NEXT_PUBLIC_PACIFICA_BUILD: process.env.ONYX_COMMIT_SHA || process.env.CF_PAGES_COMMIT_SHA || "v57"},
  // Cloudflare deployments provide these runtime modules. Keep them external in
  // the plain Next.js webpack build (local `next dev`) so Redis-backed routes compile.
  webpack(config){
    config.externals.push("cloudflare:workers", "cloudflare:sockets");
    return config;
  },
};

export default nextConfig;
