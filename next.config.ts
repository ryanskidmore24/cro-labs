import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: {
    // Vercel tells only the server which site this is. Browser code needs to know too.
    NEXT_PUBLIC_LIVE_SITE: process.env.VERCEL_ENV === "production" ? "yes" : "",
  },
};

export default nextConfig;
