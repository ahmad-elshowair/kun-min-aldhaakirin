import { STATIC_PRECACHE_ROUTES } from "@/constants/pwa";
import { getPublicPrecacheEntries } from "@/lib/pwa-precache";
import {
  isSupabasePublicAsset,
  stripRangeForCachePlugin,
} from "@/lib/sw-plugins";
import { getOfflineAudioErrorMessage } from "@/lib/utils";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const originalOnLineDescriptor = Object.getOwnPropertyDescriptor(
  Navigator.prototype,
  "onLine",
);

function setNavigatorOnLine(value: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => value,
  });
}

describe("Offline PWA helpers", () => {
  afterEach(() => {
    if (originalOnLineDescriptor) {
      Object.defineProperty(Navigator.prototype, "onLine", originalOnLineDescriptor);
    }
    delete (navigator as { onLine?: boolean }).onLine;
  });

  describe("getOfflineAudioErrorMessage", () => {
    it("returns offline-specific bilingual messages when navigator.onLine is false", () => {
      setNavigatorOnLine(false);
      expect(getOfflineAudioErrorMessage("ar")).toContain("غير متاح دون اتصال");
      expect(getOfflineAudioErrorMessage("en")).toContain(
        "Audio unavailable offline",
      );
    });

    it("returns generic bilingual playback messages when navigator.onLine is true", () => {
      setNavigatorOnLine(true);
      expect(getOfflineAudioErrorMessage("ar")).toBe("تعذّر تشغيل الصوت");
      expect(getOfflineAudioErrorMessage("en")).toBe("Unable to play audio");
    });
  });

  describe("stripRangeForCachePlugin", () => {
    it("returns requests without a Range header unchanged", async () => {
      const request = new Request("https://example.com/audio.mp3");
      const result = await stripRangeForCachePlugin.requestWillFetch!({
        request,
        event: {} as ExtendableEvent,
      });

      expect(result).toBe(request);
    });

    it("strips Range header and enforces CORS mode with omit credentials", async () => {
      const request = new Request("https://example.com/audio.mp3", {
        headers: { Range: "bytes=0-" },
      });
      const result = await stripRangeForCachePlugin.requestWillFetch!({
        request,
        event: {} as ExtendableEvent,
      });

      expect(result).not.toBe(request);
      expect(result.headers.has("range")).toBe(false);
      expect(result.mode).toBe("cors");
      expect(result.credentials).toBe("omit");
    });
  });

  describe("isSupabasePublicAsset", () => {
    it("matches public storage URLs on Supabase", () => {
      expect(
        isSupabasePublicAsset(
          new URL(
            "https://tbjhrsvkudeopmkhsiqh.supabase.co/storage/v1/object/public/kun-min-aldhaakirin/audios/6-.mp3",
          ),
        ),
      ).toBe(true);
    });

    it("rejects non-Supabase or non-public URLs", () => {
      expect(
        isSupabasePublicAsset(
          new URL("https://example.com/storage/v1/object/public/file.mp3"),
        ),
      ).toBe(false);
      expect(
        isSupabasePublicAsset(
          new URL("https://tbjhrsvkudeopmkhsiqh.supabase.co/rest/v1/adhkar"),
        ),
      ).toBe(false);
    });
  });

  describe("STATIC_PRECACHE_ROUTES", () => {
    it("contains 16 unique precached routes including /finder, /chapters, and 8 situational chapters", () => {
      expect(STATIC_PRECACHE_ROUTES).toHaveLength(16);
      expect(new Set(STATIC_PRECACHE_ROUTES).size).toBe(16);
      expect(STATIC_PRECACHE_ROUTES).toContain("/finder");
      expect(STATIC_PRECACHE_ROUTES).toContain("/chapters");
      expect(STATIC_PRECACHE_ROUTES).toContain("/chapters/anxiety");
      expect(STATIC_PRECACHE_ROUTES).toContain("/chapters/protection");
    });
  });

  describe("getPublicPrecacheEntries", () => {
    it("hashes valid public assets while skipping sw.js, swe-worker*, and .DS_Store", () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pwa-precache-"));
      try {
        fs.mkdirSync(path.join(tmpDir, "images"), { recursive: true });
        fs.writeFileSync(path.join(tmpDir, "images", "logo.png"), "png-bytes");
        fs.writeFileSync(path.join(tmpDir, ".DS_Store"), "junk");
        fs.writeFileSync(path.join(tmpDir, "sw.js"), "sw");
        fs.writeFileSync(path.join(tmpDir, "sw.js.map"), "map");
        fs.writeFileSync(path.join(tmpDir, "swe-worker-123.js"), "worker");

        const entries = getPublicPrecacheEntries(tmpDir);
        expect(entries).toHaveLength(1);
        expect(entries[0].url).toBe("/images/logo.png");
        expect(entries[0].revision).toMatch(/^[a-f0-9]{16}$/);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
});
