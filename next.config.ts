import { DAILY_CATEGORY_SLUGS } from "./src/constants/chapters";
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
  reloadOnOnline: false,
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
  async redirects() {
    return DAILY_CATEGORY_SLUGS.map((slug) => ({
      source: `/chapters/${slug}`,
      destination: `/${slug}`,
      permanent: true,
    }));
  },
};

export default process.env.NODE_ENV === "development"
  ? nextConfig
  : withSerwist(nextConfig);
