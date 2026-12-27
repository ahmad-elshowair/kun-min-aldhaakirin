import {
  createMediaCacheHandler,
  isSupabasePublicAsset,
} from "@/lib/sw-plugins";
import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";

import {
  Serwist,
  CacheableResponsePlugin,
  ExpirationPlugin,
  NetworkFirst,
  NetworkOnly,
} from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      // Audio files live in the Supabase bucket - cache full 200 CORS responses for 30 days
      matcher: ({ url }) =>
        isSupabasePublicAsset(url) &&
        /\.(?:mp3|wav|ogg|m4a)$/i.test(url.pathname),
      handler: createMediaCacheHandler("dhikr-Audio", 60),
    },
    {
      // Intro video in the Supabase bucket - cache full 200 CORS responses for 30 days
      matcher: ({ url }) =>
        isSupabasePublicAsset(url) && /\.(?:mp4|webm)$/i.test(url.pathname),
      handler: createMediaCacheHandler("dhikr-Video", 5),
    },
    {
      // Runtime HTML navigation fallback cache for any non-precached pages
      matcher: ({ request, sameOrigin, url: { pathname } }) =>
        sameOrigin &&
        request.mode === "navigate" &&
        !pathname.startsWith("/api/"),
      handler: new NetworkFirst({
        cacheName: "pages",
        plugins: [
          new CacheableResponsePlugin({ statuses: [200] }),
          new ExpirationPlugin({
            maxEntries: 32,
            maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
            maxAgeFrom: "last-used",
          }),
        ],
      }),
    },
    {
      // Never cache Dhikr Finder API responses or fall back to /offline
      matcher: ({ sameOrigin, url: { pathname } }) =>
        sameOrigin && pathname === "/api/dhikr-finder",
      method: "POST",
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ sameOrigin, url: { pathname } }) =>
        sameOrigin && pathname === "/api/dhikr-finder",
      method: "GET",
      handler: new NetworkOnly(),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [
      {
        url: "/offline",
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

serwist.addEventListeners();
