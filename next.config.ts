import { getAdditionalPrecacheEntries } from "@/lib/pwa-precache";
import withSerwistInit from "@serwist/next";
import type { NextConfig } from "next";

/**
 * withSerwistInit is a function that returns a Next.js config object.
 */
const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  cacheOnNavigation: true,
  additionalPrecacheEntries: getAdditionalPrecacheEntries(),
  disable: process.env.NODE_ENV === "development",
});

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "tbjhrsvkudeopmkhsiqh.supabase.co",
      },
    ],
  },
};

export default process.env.NODE_ENV === "development"
  ? nextConfig
  : withSerwist(nextConfig);
