import {
  CacheFirst,
  CacheableResponsePlugin,
  ExpirationPlugin,
  RangeRequestsPlugin,
  type SerwistPlugin,
} from "serwist";

const THIRTY_DAYS_SECONDS = 60 * 60 * 24 * 30;

/**
 * Strip Range headers on cache misses so Supabase returns a cacheable 200 OK
 * CORS response; RangeRequestsPlugin then slices it into 206 responses offline.
 */
export const stripRangeForCachePlugin: SerwistPlugin = {
  requestWillFetch: async ({ request }) => {
    if (!request.headers.has("range")) {
      return request;
    }
    const headers = new Headers(request.headers);
    headers.delete("range");
    return new Request(request.url, {
      method: request.method,
      headers,
      mode: "cors",
      credentials: "omit",
      redirect: request.redirect,
    });
  },
};

/**
 * Match public storage assets hosted in the Supabase project bucket.
 */
export const isSupabasePublicAsset = (url: URL): boolean =>
  url.hostname.endsWith(".supabase.co") &&
  url.pathname.startsWith("/storage/v1/object/public/");

/**
 * Create a CacheFirst media handler that stores full 200 CORS responses
 * and serves offline byte-range requests cleanly.
 */
export function createMediaCacheHandler(
  cacheName: string,
  maxEntries: number,
): CacheFirst {
  return new CacheFirst({
    cacheName,
    plugins: [
      stripRangeForCachePlugin,
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({
        maxEntries,
        maxAgeSeconds: THIRTY_DAYS_SECONDS,
        maxAgeFrom: "last-used",
      }),
      new RangeRequestsPlugin(),
    ],
  });
}
