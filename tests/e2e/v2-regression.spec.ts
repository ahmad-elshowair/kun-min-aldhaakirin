import { expect, test, type Page } from "@playwright/test";

// ───── CONSTANTS & FIXTURES ──────────────────────────────

const DAILY_ROUTES = ["/morning", "/evening", "/prayer", "/sleeping"] as const;

const SITUATIONAL_ROUTES = [
  "/chapters/anxiety",
  "/chapters/travel",
  "/chapters/anger",
  "/chapters/illness",
  "/chapters/rain",
  "/chapters/mosque",
  "/chapters/waking_up",
  "/chapters/protection",
] as const;

const SAMPLE_DHIKR = {
  id: "11111111-1111-4111-8111-111111111111",
  dhikr: "اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ",
  translation: "O Allah, I seek refuge in You from anxiety and sorrow.",
  transliteration: "Allahumma inni a'udhu bika minal-hammi wal-hazan",
  bless: "من أدعية تفريج الهم والحزن",
  bless_en: "A prophetic supplication for relief from anxiety and sorrow.",
  repeat: 1,
  audio: null,
  narrator_ar: "أنس بن مالك",
  narrator_en: "Anas ibn Malik",
  source_book_ar: "صحيح البخاري",
  source_book_en: "Sahih al-Bukhari",
  hadith_number: "6369",
  grade_ar: "صحيح",
  grade_en: "Sahih",
  source_url: "https://sunnah.com/bukhari:6369",
  hisn_number: 120,
  categories_ar: ["الهم والحزن"],
  categories_en: ["Anxiety & Distress"],
};

const GROUNDED_RESPONSE = {
  status: "ok",
  mode: "grounded",
  fallback: false,
  fallbackReason: null,
  replyLanguage: "en",
  notices: [],
  suggestions: [
    {
      rank: 1,
      reason: "Directly asks Allah for refuge from worry and grief.",
      dhikr: SAMPLE_DHIKR,
    },
  ],
};

// ───── HELPERS ──────────────────────────────

async function switchToLanguage(page: Page, language: "en" | "ar") {
  const toggle = page.locator('button:visible:has-text("Toggle language")');
  await expect(toggle).toBeVisible();
  await toggle.click();
  const label = language === "en" ? /English/i : /عربى/;
  const item = page.getByRole("menuitem", { name: label });
  await expect(item).toBeVisible();
  await item.click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

function attachHydrationAndErrorCollectors(page: Page): {
  hydrationErrors: string[];
  runtimeErrors: string[];
} {
  const hydrationErrors: string[] = [];
  const runtimeErrors: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") {
      const text = msg.text();
      if (/hydration|did not match/i.test(text)) {
        hydrationErrors.push(text);
      }
    }
  });
  page.on("pageerror", (err) => {
    if (/hydration|did not match/i.test(err.message)) {
      hydrationErrors.push(err.message);
    } else {
      runtimeErrors.push(err.message);
    }
  });

  return { hydrationErrors, runtimeErrors };
}

async function parseCounterLabel(label: string): Promise<{
  current: number;
  max: number;
}> {
  const match = /Dhikr counter:\s*(\d+)\s*of\s*(\d+)/.exec(label);
  if (!match) {
    throw new Error(`Unexpected counter aria-label: ${label}`);
  }
  return { current: Number(match[1]), max: Number(match[2]) };
}

// ───── DAILY ROUTINES REGRESSION ──────────────────────────────

test.describe("Daily routines full regression", () => {
  test("preserves counters across ar/en, resets cleanly, and handles complete & empty Citations across all 4 routes", async ({
    page,
  }) => {
    const { hydrationErrors, runtimeErrors } =
      attachHydrationAndErrorCollectors(page);

    await page.addInitScript(() => {
      localStorage.setItem(
        "kun-min-aldhaakirin-language",
        JSON.stringify({ state: { language: "en" }, version: 0 }),
      );
    });

    for (const route of DAILY_ROUTES) {
      await page.goto(route);
      await expect(page.locator("article").first()).toBeVisible();

      const firstCounter = page
        .locator('[role="button"][aria-label^="Dhikr counter:"]')
        .first();
      await expect(firstCounter).toBeVisible();

      const initialLabel =
        (await firstCounter.getAttribute("aria-label")) ?? "";
      const { max } = await parseCounterLabel(initialLabel);
      expect(max).toBeGreaterThan(0);

      for (let step = 1; step <= max; step++) {
        await firstCounter.click();
        await expect(firstCounter).toHaveAttribute(
          "aria-label",
          `Dhikr counter: ${step} of ${max}`,
        );
      }

      // Counter value must persist across bilingual switches.
      await switchToLanguage(page, "ar");
      await expect(firstCounter).toHaveAttribute(
        "aria-label",
        `Dhikr counter: ${max} of ${max}`,
      );
      await switchToLanguage(page, "en");
      await expect(firstCounter).toHaveAttribute(
        "aria-label",
        `Dhikr counter: ${max} of ${max}`,
      );

      // Reset button is icon-only without an accessible name inside the counter container.
      const resetButton = firstCounter.locator("button");
      await resetButton.click();
      await expect(firstCounter).toHaveAttribute(
        "aria-label",
        `Dhikr counter: 0 of ${max}`,
      );

      // Complete-citation card renders full metadata and Grade badge inside BlessModal.
      const citedCard = page
        .locator("article")
        .filter({
          has: page.locator("span", { hasText: /^(Sahih|Hasan)$/ }),
        })
        .filter({ has: page.locator('button[aria-label^="View details:"]') })
        .first();
      await expect(citedCard).toBeVisible();

      const citedTrigger = citedCard
        .locator('button[aria-label^="View details:"]')
        .first();
      await citedTrigger.click();

      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(
        dialog.locator("dt", { hasText: /^Narrator$/ }),
      ).toBeVisible();
      await expect(dialog.locator("dt", { hasText: /^Book$/ })).toBeVisible();
      await expect(
        dialog.locator("dt", { hasText: /^Hadith number$/ }),
      ).toBeVisible();
      await expect(dialog.getByText(/\b(Sahih|Hasan)\b/).first()).toBeVisible();

      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }

    // Empty-citation DOM check pinned to /morning (8 empty-citation rows in live Corpus).
    await page.goto("/morning");
    await expect(page.locator("article").first()).toBeVisible();

    const emptyCitationCards = page.locator("article").filter({
      hasNot: page.locator("bdi", { hasText: /^#\d+[a-zA-Z]?$/ }),
    });
    const emptyCount = await emptyCitationCards.count();
    expect(emptyCount).toBeGreaterThan(0);

    for (let i = 0; i < emptyCount; i++) {
      const card = emptyCitationCards.nth(i);
      const trigger = card.locator('button[aria-label^="View details:"]');
      if ((await trigger.count()) === 0) continue;

      await trigger.first().click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("dt", { hasText: /^Narrator$/ })).toHaveCount(
        0,
      );
      await expect(dialog.locator("dt", { hasText: /^Book$/ })).toHaveCount(0);
      await expect(
        dialog.locator("dt", { hasText: /^Hadith number$/ }),
      ).toHaveCount(0);
      await expect(dialog.getByText(/^(Sahih|Hasan|صحيح|حسن)$/)).toHaveCount(0);

      const sourceLink = dialog.locator('a[target="_blank"]');
      if ((await sourceLink.count()) > 0) {
        const href = await sourceLink.first().getAttribute("href");
        expect(href).toMatch(/^https:\/\/sunnah\.com\/hisn:\d+$/);
      }

      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }

    expect(hydrationErrors).toEqual([]);
    // Blocking service workers prevents Serwist's client registration from obtaining a SW object.
    const appRuntimeErrors = runtimeErrors.filter(
      (msg) =>
        !msg.includes(
          "Cannot read properties of undefined (reading 'waiting')",
        ),
    );
    expect(appRuntimeErrors).toEqual([]);
  });
});

// ───── CHAPTERS & GLOBAL FINDER FAB ──────────────────────────────

test.describe("Chapters directory, situational pages & Finder FAB", () => {
  test("navigates Home -> Chapters with bilingual filter, loads all 8 SSG situational routes, restores focus, and toggles FAB visibility", async ({
    page,
  }) => {
    const { hydrationErrors, runtimeErrors } =
      attachHydrationAndErrorCollectors(page);

    await page.addInitScript(() => {
      localStorage.setItem(
        "kun-min-aldhaakirin-language",
        JSON.stringify({ state: { language: "en" }, version: 0 }),
      );
    });

    await page.goto("/");
    await expect(page.locator('a[href="/finder"]').first()).toBeVisible();

    const chaptersNavLink = page.locator('a[href="/chapters"]').first();
    await expect(chaptersNavLink).toBeVisible();
    await chaptersNavLink.click();
    await expect(page).toHaveURL(/\/chapters$/);

    const chapterCards = page
      .locator(
        'a[href^="/chapters/"], a[href="/morning"], a[href="/evening"], a[href="/prayer"], a[href="/sleeping"]',
      )
      .filter({ has: page.locator("h3") });
    await expect(chapterCards).toHaveCount(12);

    const filterInput = page.getByRole("searchbox");
    await filterInput.fill("travel");
    await expect(chapterCards).toHaveCount(1);
    await expect(chapterCards.first()).toHaveAttribute(
      "href",
      "/chapters/travel",
    );

    await filterInput.fill("السفر");
    await expect(chapterCards).toHaveCount(1);
    await expect(chapterCards.first()).toHaveAttribute(
      "href",
      "/chapters/travel",
    );

    await filterInput.fill("مطر");
    await expect(chapterCards).toHaveCount(1);
    await expect(chapterCards.first()).toHaveAttribute(
      "href",
      "/chapters/rain",
    );

    const clearFilterBtn = page.getByRole("button", {
      name: /Clear filter|مسح التصفية/i,
    });
    if ((await clearFilterBtn.count()) > 0) {
      await clearFilterBtn.first().click();
    } else {
      await filterInput.fill("");
    }
    await expect(chapterCards).toHaveCount(12);

    for (const route of SITUATIONAL_ROUTES) {
      await page.goto(route);
      await expect(page.locator("h1").first()).toBeVisible();
      expect(await page.locator("article").count()).toBeGreaterThan(0);
      await expect(page.locator('a[href="/chapters"]').first()).toBeVisible();
    }

    // Focus restoration on /chapters/anxiety BlessModal Escape.
    await page.goto("/chapters/anxiety");
    const trigger = page
      .locator(
        'button[aria-label^="View details:"], button[aria-label^="عرض التفاصيل:"]',
      )
      .first();
    await expect(trigger).toBeVisible();
    await trigger.focus();
    await trigger.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    // Global Finder FAB / link visible on non-Finder routes and hidden on /finder.
    for (const route of [
      "/",
      "/morning",
      "/evening",
      "/prayer",
      "/sleeping",
      "/chapters",
      "/chapters/anxiety",
    ]) {
      await page.goto(route);
      await expect(page.locator('a[href="/finder"]').first()).toBeVisible();
    }

    await page.goto("/finder");
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(page.locator('a[href="/finder"]')).toHaveCount(0);

    expect(hydrationErrors).toEqual([]);
    // Blocking service workers prevents Serwist's client registration from obtaining a SW object.
    const appRuntimeErrors = runtimeErrors.filter(
      (msg) =>
        !msg.includes(
          "Cannot read properties of undefined (reading 'waiting')",
        ),
    );
    expect(appRuntimeErrors).toEqual([]);
  });
});

// ───── DHIKR FINDER CHIPS, VALIDATION & ERROR RECOVERY ──────────────────────────────

test.describe("Dhikr Finder interactive states & error recovery (mocked API)", () => {
  test.use({ serviceWorkers: "block" });

  test("handles chip single submit, invalid inputs, clear focus return, 429/503/500 retry, and network drop recovery", async ({
    page,
  }) => {
    const { hydrationErrors, runtimeErrors } =
      attachHydrationAndErrorCollectors(page);

    let apiCallCount = 0;
    let routeMode: "grounded" | "429" | "503" | "500" | "network_drop" =
      "grounded";

    await page.route("**/api/dhikr-finder", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      apiCallCount += 1;

      if (routeMode === "network_drop") {
        await route.abort("failed");
        return;
      }
      if (routeMode === "429") {
        await route.fulfill({
          status: 429,
          contentType: "application/json",
          headers: { "Cache-Control": "no-store" },
          body: JSON.stringify({
            error: {
              code: "rate_limited",
              message: "Rate limit bucket exceeded 429 stacktrace",
            },
          }),
        });
        return;
      }
      if (routeMode === "503") {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          headers: { "Cache-Control": "no-store" },
          body: JSON.stringify({
            error: {
              code: "service_unavailable",
              message: "DB connection pool unavailable 503",
            },
          }),
        });
        return;
      }
      if (routeMode === "500") {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          headers: { "Cache-Control": "no-store" },
          body: JSON.stringify({
            error: {
              code: "internal_error",
              message: "Unhandled error at pipeline.ts:999 500",
            },
          }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "Cache-Control": "no-store" },
        body: JSON.stringify(GROUNDED_RESPONSE),
      });
    });

    await page.goto("/finder");
    await switchToLanguage(page, "en");

    // 1. Quick-situation chip dispatches exactly 1 request and opens/closes BlessModal.
    await page.getByRole("button", { name: "Anxiety & Distress" }).click();
    await expect(
      page.getByText("Directly asks Allah for refuge from worry and grief."),
    ).toBeVisible();
    expect(apiCallCount).toBe(1);

    const blessTrigger = page
      .locator("article")
      .first()
      .getByRole("button", { name: /View details:/i });
    await blessTrigger.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // 2. Clear button empties input and restores focus to the searchbox.
    const input = page.getByRole("searchbox");
    const clearBtn = page.locator(
      'button[aria-label*="Clear"], button[aria-label="مسح النص"]',
    );
    await clearBtn.click();
    await expect(input).toHaveValue("");
    await expect(input).toBeFocused();

    // 3. Four invalid client inputs show role="alert" linked via aria-describedby with 0 backend calls.
    const submitBtn = page.getByRole("button", { name: "Find Adhkar" });
    const countBeforeInvalid = apiCallCount;
    for (const badInput of ["", "a", "12345", "a".repeat(301)]) {
      await input.fill(badInput);
      await submitBtn.click();

      const alert = page.locator("#dhikr-finder-validation");
      await expect(alert).toBeVisible();
      await expect(alert).toHaveAttribute("role", "alert");
      await expect(input).toHaveAttribute(
        "aria-describedby",
        "dhikr-finder-validation",
      );
      await expect(input).toHaveAttribute("aria-invalid", "true");
    }
    expect(apiCallCount).toBe(countBeforeInvalid);

    // 4. Mocked HTTP 429, 503, and 500 show distinct banners with zero raw status/stack leaks and recover on Retry.
    const errorCases: Array<{
      mode: "429" | "503" | "500";
      bannerRegex: RegExp;
      leakRegex: RegExp;
    }> = [
      {
        mode: "429",
        bannerRegex: /Too many searches right now/i,
        leakRegex: /429|stacktrace|bucket exceeded/i,
      },
      {
        mode: "503",
        bannerRegex: /The finder is temporarily unavailable/i,
        leakRegex: /503|connection pool/i,
      },
      {
        mode: "500",
        bannerRegex: /Something went wrong while finding adhkar/i,
        leakRegex: /500|pipeline\.ts|Unhandled error/i,
      },
    ];

    for (const errorCase of errorCases) {
      routeMode = errorCase.mode;
      await input.fill("I feel anxious before an exam");
      await submitBtn.click();

      await expect(
        page.locator("p", { hasText: errorCase.bannerRegex }),
      ).toBeVisible();
      await expect(page.getByText(errorCase.leakRegex)).toHaveCount(0);

      routeMode = "grounded";
      await page.getByRole("button", { name: "Try again" }).click();
      await expect(
        page.getByText("Directly asks Allah for refuge from worry and grief."),
      ).toBeVisible();
    }

    // 5. Mocked transport failure (TypeError) shows calm offline banner and recovers on reconnect.
    routeMode = "network_drop";
    await input.fill("I need calm before travel");
    await submitBtn.click();

    await expect(
      page.locator("p", { hasText: /You are offline\. Live search is paused/ }),
    ).toBeVisible();
    await expect(page.getByText(/TypeError|Failed to fetch/i)).toHaveCount(0);

    routeMode = "grounded";
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(
      page.locator("p", { hasText: /You are offline\. Live search is paused/ }),
    ).toHaveCount(0);

    await submitBtn.click();
    await expect(
      page.getByText("Directly asks Allah for refuge from worry and grief."),
    ).toBeVisible();

    expect(hydrationErrors).toEqual([]);
    // Blocking service workers prevents Serwist's client registration from obtaining a SW object.
    const appRuntimeErrors = runtimeErrors.filter(
      (msg) =>
        !msg.includes(
          "Cannot read properties of undefined (reading 'waiting')",
        ),
    );
    expect(appRuntimeErrors).toEqual([]);
  });
});
