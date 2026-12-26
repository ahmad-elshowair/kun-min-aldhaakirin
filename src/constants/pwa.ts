import { SITUATIONAL_CATEGORY_SLUGS } from "./chapters";

// ───── PWA PRECACHE ROUTES ──────────────────────────────

export const STATIC_PRECACHE_ROUTES = [
  "/",
  "/morning",
  "/evening",
  "/prayer",
  "/sleeping",
  "/offline",
  "/finder",
  "/chapters",
  ...SITUATIONAL_CATEGORY_SLUGS.map((slug) => `/chapters/${slug}`),
] as const;
