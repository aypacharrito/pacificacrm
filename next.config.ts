import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cloudflare deployments provide these runtime modules. Keep them external in
  // the plain Next.js webpack build (local `next dev`) so Redis-backed routes compile.
  webpack(config){
    config.externals.push("cloudflare:workers", "cloudflare:sockets");
    return config;
  },
};

export default nextConfig;
