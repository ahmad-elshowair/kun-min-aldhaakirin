import { expect, test, type Page } from "@playwright/test";

async function waitForServiceWorkerControl(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener(
          "controllerchange",
          () => resolve(),
          { once: true },
        );
      });
    }
  });
}

async function getPrecacheUrls(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const names = await caches.keys();
    const precacheName = names.find((name) => name.includes("precache"));
    if (!precacheName) return [];
    const cache = await caches.open(precacheName);
    const keys = await cache.keys();
    return keys.map((req) => new URL(req.url).pathname);
  });
}

test.describe("Offline PWA behavior", () => {
  test("precaches all static routes & local assets and reloads / offline", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await waitForServiceWorkerControl(page);

    const precachedPaths = await getPrecacheUrls(page);
    for (const expectedPath of [
      "/",
      "/morning",
      "/evening",
      "/prayer",
      "/sleeping",
      "/offline",
      "/images/arabic-logo.png",
      "/images/english-logo.png",
      "/images/egypt.png",
      "/images/united-states.png",
    ]) {
      expect(precachedPaths).toContain(expectedPath);
    }

    await context.setOffline(true);
    await page.reload();

    await expect(
      page.getByRole("heading", {
        name: /Intro Video unavailable offline|الفيديو التعريفي غير متاح دون اتصال/,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: /You are offline|أنت غير متصل بالإنترنت/,
      }),
    ).toHaveCount(0);
  });

  test("all 4 adhkar routes work offline without prior visit and switch languages with intact images", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await waitForServiceWorkerControl(page);

    await context.setOffline(true);

    for (const route of ["/morning", "/evening", "/prayer", "/sleeping"]) {
      await page.goto(route);
      await expect(page.locator("article").first()).toBeVisible();
      const count = await page.locator("article").count();
      expect(count).toBeGreaterThan(0);
    }

    await page.goto("/morning");
    await page.locator('button:visible:has-text("Toggle language")').click();
    await page.getByRole("menuitem", { name: /English/i }).click();

    await expect(
      page.getByRole("heading", { name: "Morning Adhkar" }),
    ).toBeVisible();

    const imageStates = await page.evaluate(() => {
      return Array.from(document.querySelectorAll("img"))
        .filter((img) => {
          const style = window.getComputedStyle(img);
          return (
            style.display !== "none" &&
            style.visibility !== "hidden" &&
            img.getBoundingClientRect().width > 0
          );
        })
        .map((img) => ({
          src: img.src,
          complete: img.complete,
          naturalWidth: img.naturalWidth,
        }));
    });

    expect(imageStates.length).toBeGreaterThan(0);
    for (const img of imageStates) {
      expect(img.complete, `Image not complete: ${img.src}`).toBe(true);
      expect(img.naturalWidth, `Broken image: ${img.src}`).toBeGreaterThan(0);
    }
  });

  test("persists dhikr counters offline and does not persist _hasHydrated in language store", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await waitForServiceWorkerControl(page);

    await context.setOffline(true);
    await page.goto("/morning");

    const firstCounter = page
      .locator('[role="button"][aria-label^="Dhikr counter"]')
      .first();
    await expect(firstCounter).toBeVisible();
    await firstCounter.click();
    await expect(firstCounter).toHaveAttribute(
      "aria-label",
      /Dhikr counter: 1 of/,
    );

    await page.reload();
    await expect(firstCounter).toHaveAttribute(
      "aria-label",
      /Dhikr counter: 1 of/,
    );

    const storageCheck = await page.evaluate(() => {
      const countsRaw = localStorage.getItem("kun-min-aldhaakirin-counts");
      const langRaw = localStorage.getItem("kun-min-aldhaakirin-language");
      return {
        counts: countsRaw ? JSON.parse(countsRaw) : null,
        lang: langRaw ? JSON.parse(langRaw) : null,
      };
    });

    expect(Object.values(storageCheck.counts.state.counts)).toContain(1);
    expect(storageCheck.lang.state).not.toHaveProperty("_hasHydrated");
  });

  test("serves /offline fallback for unknown routes with bilingual toggle and Try Again button", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await waitForServiceWorkerControl(page);

    await context.setOffline(true);
    await page.goto("/does-not-exist");

    await expect(
      page.getByRole("heading", { name: /أنت غير متصل بالإنترنت/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "إعادة المحاولة" }),
    ).toBeVisible();

    await page.locator('button:visible:has-text("Toggle language")').click();
    await page.getByRole("menuitem", { name: /English/i }).click();

    await expect(
      page.getByRole("heading", { name: /You are offline/ }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Try Again" })).toBeVisible();
  });

  test("caches played audio as 200 CORS, serves 206 range slices offline, and shows error UI for uncached audio offline", async ({
    page,
    context,
  }) => {
    await page.goto("/morning");
    await waitForServiceWorkerControl(page);

    const dhikrCardsWithAudio = page
      .locator("article")
      .filter({ has: page.locator('button[aria-label="Play audio"]') });
    const targetCard = dhikrCardsWithAudio.nth(3);
    const targetAudioSrc = await targetCard
      .locator("audio")
      .getAttribute("src");
    expect(targetAudioSrc).toBeTruthy();

    await targetCard.locator('button[aria-label="Play audio"]').click();

    await expect
      .poll(
        async () => {
          return page.evaluate(async (audioUrl) => {
            const names = await caches.keys();
            if (!names.includes("dhikr-Audio")) return null;
            const cache = await caches.open("dhikr-Audio");
            const match = await cache.match(audioUrl!);
            if (!match) return null;
            return { status: match.status, type: match.type };
          }, targetAudioSrc);
        },
        { timeout: 25_000 },
      )
      .toEqual({ status: 200, type: "cors" });

    const pauseBtn = targetCard.locator('button[aria-label="Pause audio"]');
    if ((await pauseBtn.count()) > 0) {
      await pauseBtn.click();
    }

    await context.setOffline(true);
    await page.reload();

    const offlineRangeResult = await page.evaluate(async (audioUrl) => {
      const res = await fetch(audioUrl!, {
        headers: { Range: "bytes=0-1023" },
      });
      const buf = await res.arrayBuffer();
      return {
        status: res.status,
        contentRange: res.headers.get("content-range"),
        byteLength: buf.byteLength,
      };
    }, targetAudioSrc);

    expect(offlineRangeResult.status).toBe(206);
    expect(offlineRangeResult.byteLength).toBe(1024);
    expect(offlineRangeResult.contentRange).toContain("bytes 0-1023/");

    const uncachedCard = dhikrCardsWithAudio.first();
    await expect(
      uncachedCard.locator('button[aria-label="Play audio"]'),
    ).toBeVisible();
    await uncachedCard.locator('button[aria-label="Play audio"]').click();

    await expect(uncachedCard.getByRole("alert")).toBeVisible();
    await expect(
      uncachedCard.locator('button[aria-label="Pause audio"]'),
    ).toHaveCount(0);
    await expect(
      uncachedCard.locator('button[aria-label="Play audio"]'),
    ).toBeVisible();
  });

  test("recovers cleanly when returning online from /offline", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await waitForServiceWorkerControl(page);

    await context.setOffline(true);
    await page.goto("/does-not-exist");
    await expect(
      page.getByRole("heading", { name: /أنت غير متصل بالإنترنت/ }),
    ).toBeVisible();

    await context.setOffline(false);
    await page.goto("/evening");
    await expect(
      page.getByRole("heading", { name: /أذكار المساء|Evening Adhkar/ }),
    ).toBeVisible();
  });

  test("bypasses service worker cache for /api/dhikr-finder online and rejects offline", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await waitForServiceWorkerControl(page);

    const onlineCheck = await page.evaluate(async () => {
      const postRes = await fetch("/api/dhikr-finder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "x", language: "en" }),
      });
      const getRes = await fetch("/api/dhikr-finder", { method: "GET" });

      const cachedApiUrls: string[] = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) {
          if (new URL(req.url).pathname === "/api/dhikr-finder") {
            cachedApiUrls.push(req.url);
          }
        }
      }

      return {
        postStatus: postRes.status,
        postCacheControl: postRes.headers.get("cache-control"),
        getStatus: getRes.status,
        getCacheControl: getRes.headers.get("cache-control"),
        cachedApiUrls,
      };
    });

    expect(onlineCheck.postStatus).toBe(400);
    expect(onlineCheck.postCacheControl).toBe("no-store");
    expect(onlineCheck.getStatus).toBe(405);
    expect(onlineCheck.getCacheControl).toBe("no-store");
    expect(onlineCheck.cachedApiUrls).toEqual([]);

    await context.setOffline(true);

    const offlineCheck = await page.evaluate(async () => {
      const attempt = async (init: RequestInit) => {
        try {
          const res = await fetch("/api/dhikr-finder", init);
          return { failed: false, status: res.status };
        } catch {
          return { failed: true, status: null };
        }
      };

      const post = await attempt({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "travel anxiety", language: "en" }),
      });
      const get = await attempt({ method: "GET" });
      return { post, get };
    });

    expect(offlineCheck.post.failed).toBe(true);
    expect(offlineCheck.get.failed).toBe(true);
  });
});
