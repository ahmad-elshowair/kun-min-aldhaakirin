import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type PrecacheManifestEntry = {
  url: string;
  revision: string;
};

export const STATIC_PRECACHE_ROUTES = [
  "/",
  "/morning",
  "/evening",
  "/prayer",
  "/sleeping",
  "/offline",
] as const;

const IGNORED_PUBLIC_FILES = new Set([".DS_Store", "sw.js", "sw.js.map"]);

/**
 * Resolve a deterministic build revision so precached routes are not
 * invalidated unnecessarily across identical rebuilds.
 */
export function getBuildRevision(): string {
  const ciSha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
  if (ciSha) {
    return ciSha;
  }
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
  } catch {
    return "v1";
  }
}

/**
 * Walk `public/` and compute content-hashed precache entries because supplying
 * `additionalPrecacheEntries` disables @serwist/next's default public glob.
 */
export function getPublicPrecacheEntries(
  publicDir: string = path.join(process.cwd(), "public"),
): PrecacheManifestEntry[] {
  if (!fs.existsSync(publicDir)) {
    return [];
  }

  const entries: PrecacheManifestEntry[] = [];

  const walk = (dir: string) => {
    for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, dirent.name);
      if (dirent.isDirectory()) {
        walk(fullPath);
        continue;
      }
      if (
        IGNORED_PUBLIC_FILES.has(dirent.name) ||
        dirent.name.startsWith("swe-worker")
      ) {
        continue;
      }
      const relPosixPath = path
        .relative(publicDir, fullPath)
        .split(path.sep)
        .join("/");
      const revision = createHash("sha256")
        .update(fs.readFileSync(fullPath))
        .digest("hex")
        .slice(0, 16);
      entries.push({ url: `/${relPosixPath}`, revision });
    }
  };

  walk(publicDir);
  return entries;
}

/**
 * Combine static app routes and public/ asset entries for Serwist precaching.
 */
export function getAdditionalPrecacheEntries(): PrecacheManifestEntry[] {
  const buildRevision = getBuildRevision();
  const routeEntries: PrecacheManifestEntry[] = STATIC_PRECACHE_ROUTES.map(
    (url) => ({
      url,
      revision: buildRevision,
    }),
  );

  return [...routeEntries, ...getPublicPrecacheEntries()];
}
