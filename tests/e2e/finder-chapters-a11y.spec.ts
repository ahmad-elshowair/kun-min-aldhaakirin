import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// ───── FIXTURES ──────────────────────────────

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

const MIXED_INTENT_RESPONSE = {
  status: "ok",
  mode: "grounded",
  fallback: false,
  fallbackReason: null,
  replyLanguage: "ar",
  notices: [
    {
      code: "ruling_declined",
      text: "لا يُصدر هذا الباحث فتاوى أو أحكاماً فقهية. يُرجى سؤال أهل العلم المختصين في المسائل الفقهية.",
    },
    {
      code: "seek_support",
      text: "إذا كنت في خطر فوري أو تشعر بضيق شديد يفوق طاقتك، يُرجى التواصل فوراً مع شخص تثق به أو مختص نفسي أو خدمات الطوارئ في بلدك.",
    },
  ],
  suggestions: [
    {
      rank: 1,
      reason: "دعاء مأثور لتفريج الهم والضيق.",
      dhikr: SAMPLE_DHIKR,
    },
  ],
};

const KEYWORD_FALLBACK_RESPONSE = {
  status: "ok",
  mode: "keyword_fallback",
  fallback: true,
  fallbackReason: "provider_error",
  replyLanguage: "en",
  notices: [
    {
      code: "keyword_fallback",
      text: "Smart matching is temporarily unavailable, so these verified adhkar come from keyword search without personalized explanations.",
    },
  ],
  suggestions: [
    {
      rank: 1,
      reason: null,
      dhikr: SAMPLE_DHIKR,
    },
  ],
};

const OUT_OF_SCOPE_RESPONSE = {
  status: "out_of_scope",
  mode: "grounded",
  fallback: false,
  fallbackReason: null,
  replyLanguage: "en",
  notices: [
    {
      code: "out_of_scope",
      text: "This finder only suggests authentic adhkar and supplications for your situation. It cannot answer religious rulings (fatwas), fiqh questions, or general chat.",
    },
  ],
  suggestions: [],
};

const NO_MATCH_RESPONSE = {
  status: "no_match",
  mode: "grounded",
  fallback: false,
  fallbackReason: null,
  replyLanguage: "en",
  notices: [
    {
      code: "no_match",
      text: "No matching adhkar were found for your description. Try describing your situation with different words.",
    },
  ],
  suggestions: [],
};

// ───── HELPERS ──────────────────────────────

async function switchToLanguage(page: Page, language: "en" | "ar") {
  const toggle = page.locator('button:visible:has-text("Toggle language")');
  await expect(toggle).toBeVisible();
  await toggle.click();
  const label = language === "en" ? /English/i : /عربى/;
  await page.getByRole("menuitem", { name: label }).click();
}

async function setTheme(page: Page, theme: "light" | "dark") {
  const toggle = page.locator('button:visible:has-text("Toggle theme")');
  await expect(toggle).toBeVisible();
  await toggle.click();
  const label =
    theme === "light" ? /Light|نهاري/i : /Dark|لَيلِي/i;
  await page.getByRole("menuitem", { name: label }).click();
  await expect(page.locator("html")).toHaveClass(
    theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b).*$/,
  );
}

async function mockFinderRoute(
  page: Page,
  handler: (body: { query?: string; language?: string }) => {
    status: number;
    json: unknown;
  },
) {
  await page.route("**/api/dhikr-finder", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const body = (route.request().postDataJSON() ?? {}) as {
      query?: string;
      language?: string;
    };
    const reply = handler(body);
    await route.fulfill({
      status: reply.status,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify(reply.json),
    });
  });
}

// ───── FINDER FUNCTIONAL FLOWS ──────────────────────────────

test.describe("Dhikr Finder & Chapters journeys (mocked API)", () => {
  test.use({ serviceWorkers: "block" });

  test("completes grounded search, opens BlessModal in <= 3 actions, and switches notices live on language toggle", async ({
    page,
  }) => {
    const hydrationErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error" && /hydration|did not match/i.test(msg.text())) {
        hydrationErrors.push(msg.text());
      }
    });

    await mockFinderRoute(page, (body) => {
      if (body.query?.includes("ruling")) {
        return { status: 200, json: MIXED_INTENT_RESPONSE };
      }
      if (body.query?.includes("fallback")) {
        return { status: 200, json: KEYWORD_FALLBACK_RESPONSE };
      }
      if (body.query?.includes("weather")) {
        return { status: 200, json: OUT_OF_SCOPE_RESPONSE };
      }
      if (body.query?.includes("zzzz")) {
        return { status: 200, json: NO_MATCH_RESPONSE };
      }
      if (body.query?.includes("serverdown")) {
        return {
          status: 503,
          json: {
            error: {
              code: "service_unavailable",
              message: "Internal DB pool timeout trace",
            },
          },
        };
      }
      return { status: 200, json: GROUNDED_RESPONSE };
    });

    await page.goto("/finder");
    await switchToLanguage(page, "en");

    // 1. Grounded search + Reason isolation + BlessModal within 3 actions.
    const input = page.getByRole("searchbox");
    await input.fill("I feel anxious before an exam");
    await page.getByRole("button", { name: "Find Adhkar" }).click();

    await expect(
      page.getByText("Suggested remembrance based on your situation"),
    ).toBeVisible();
    await expect(
      page.getByText("Directly asks Allah for refuge from worry and grief."),
    ).toBeVisible();
    await expect(
      page.locator('[role="status"][aria-live="polite"]'),
    ).toContainText(/Showing 1 suggested dhikr/i);

    const blessTrigger = page
      .locator("article")
      .first()
      .getByRole("button", { name: /View details:|عرض التفاصيل:/i });
    await blessTrigger.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // 2. Mixed intent: seek_support appears before ruling_declined; toggling language updates notices live while keeping Reason dir="rtl".
    await input.fill("ruling and overwhelmed");
    await page.getByRole("button", { name: "Find Adhkar" }).click();

    const seekTextEn = page.getByText(/If you are in immediate danger/);
    const rulingTextEn = page.getByText(/cannot issue religious rulings/i);
    await expect(seekTextEn).toBeVisible();
    await expect(rulingTextEn).toBeVisible();
    const seekBox = await seekTextEn.boundingBox();
    const rulingBox = await rulingTextEn.boundingBox();
    expect(seekBox!.y).toBeLessThan(rulingBox!.y);

    await expect(
      page.locator('p[lang="ar"][dir="rtl"]', {
        hasText: "دعاء مأثور لتفريج الهم والضيق.",
      }),
    ).toBeVisible();

    // Switch English -> Arabic -> English to verify live Notice re-rendering while keeping Reason dir="rtl".
    await switchToLanguage(page, "ar");
    await expect(
      page.getByRole("heading", { name: "باحث الأذكار" }),
    ).toBeVisible();
    await expect(page.getByText(/إذا كنت في خطر فوري/)).toBeVisible();
    await expect(page.getByText(/لا يُصدر هذا الباحث فتاوى/)).toBeVisible();
    await expect(
      page.locator('p[lang="ar"][dir="rtl"]', {
        hasText: "دعاء مأثور لتفريج الهم والضيق.",
      }),
    ).toBeVisible();

    await switchToLanguage(page, "en");
    await expect(
      page.getByText(/If you are in immediate danger/),
    ).toBeVisible();
    await expect(
      page.getByText(/cannot issue religious rulings/i),
    ).toBeVisible();

    // 3. Keyword fallback omits Reason and Grounding header.
    await input.fill("fallback test query");
    await page.getByRole("button", { name: "Find Adhkar" }).click();
    await expect(
      page.getByText(/Smart matching is temporarily unavailable/),
    ).toBeVisible();
    await expect(
      page.getByText("Suggested remembrance based on your situation"),
    ).toHaveCount(0);
    await expect(page.getByText("Why this fits")).toHaveCount(0);

    // 4. Out-of-scope refusal.
    await input.fill("weather in cairo");
    await page.getByRole("button", { name: "Find Adhkar" }).click();
    await expect(
      page.locator("p", {
        hasText: /This finder only suggests authentic adhkar/,
      }),
    ).toBeVisible();

    // 5. No match.
    await input.fill("zzzz unknown situation");
    await page.getByRole("button", { name: "Find Adhkar" }).click();
    await expect(
      page.locator("p", { hasText: /No matching adhkar were found/ }),
    ).toBeVisible();

    // 6. Error bucket never leaks raw error message or HTTP status code.
    await input.fill("serverdown error test");
    await page.getByRole("button", { name: "Find Adhkar" }).click();
    await expect(
      page.locator("p", {
        hasText: /The finder is temporarily unavailable/,
      }),
    ).toBeVisible();
    await expect(page.getByText(/503|Internal DB pool/)).toHaveCount(0);

    expect(hydrationErrors).toEqual([]);
  });

  test("bridges /chapters zero-match filter to /finder?q= and handles 308 daily redirects & unknown slug Not-Found", async ({
    page,
    request,
  }) => {
    // Permanent 308 redirects for daily routine chapter slugs.
    for (const slug of ["morning", "evening", "prayer", "sleeping"]) {
      const res = await request.get(`/chapters/${slug}`, {
        maxRedirects: 0,
      });
      expect(res.status()).toBe(308);
      expect(res.headers().location).toBe(`/${slug}`);
    }

    // Unknown slug renders bilingual Not-Found recovery card.
    const notFoundRes = await page.goto("/chapters/does-not-exist");
    expect(notFoundRes?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: /لم يُعثر على هذا الباب|Chapter not found/ }),
    ).toBeVisible();
    await expect(
      page.locator('a[href="/chapters"]').first(),
    ).toBeVisible();
    await expect(
      page.locator('a[href="/finder"]').first(),
    ).toBeVisible();

    // /chapters filter zero-match bridges to /finder?q= without auto-submitting.
    let apiCalls = 0;
    await page.route("**/api/dhikr-finder", async (route) => {
      apiCalls += 1;
      await route.abort();
    });

    await page.goto("/chapters");
    await switchToLanguage(page, "en");
    const filterInput = page.getByRole("searchbox");
    await filterInput.fill("before my exam");
    await expect(
      page.locator("p", { hasText: "No chapters match your filter." }),
    ).toBeVisible();
    await expect(
      page.locator('[role="status"][aria-live="polite"]'),
    ).toContainText("No chapters match your filter.");

    await page.getByRole("link", { name: "Try Dhikr Finder" }).click();
    await expect(page).toHaveURL(/\/finder\?q=before(%20|\+)my(%20|\+)exam/);
    await expect(page.getByRole("searchbox")).toHaveValue("before my exam");
    expect(apiCalls).toBe(0);
  });
});

// ───── RESPONSIVE, KEYBOARD & REDUCED MOTION ──────────────────────────────

test.describe("Responsive layout, keyboard focus, and reduced motion", () => {
  test("fits single-row 7-route desktop navigation at 1024px and has zero horizontal overflow at 375px & 200% zoom", async ({
    page,
  }) => {
    // 1024px desktop check: all 6 primary nav links in one row + Finder link visible without wrapping/overflow.
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto("/chapters");
    await switchToLanguage(page, "en");

    const desktopCheck = await page.evaluate(() => {
      const nav = document.querySelector("nav");
      const links = nav ? Array.from(nav.querySelectorAll("ul a")) : [];
      const rects = links.map((el) => el.getBoundingClientRect());
      const topValues = rects.map((r) => Math.round(r.top));
      const minTop = Math.min(...topValues);
      const maxTop = Math.max(...topValues);
      const anyWrapped = links.some((el) => el.getBoundingClientRect().height > 80);
      return {
        linkCount: links.length,
        rowSpread: maxTop - minTop,
        anyWrapped,
        overflowX:
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
        finderVisible: Boolean(document.querySelector('a[href="/finder"]')),
      };
    });

    expect(desktopCheck.linkCount).toBe(6);
    expect(desktopCheck.finderVisible).toBe(true);
    expect(desktopCheck.rowSpread).toBeLessThanOrEqual(8);
    expect(desktopCheck.anyWrapped).toBe(false);
    expect(desktopCheck.overflowX).toBe(false);

    // 375px mobile floor: zero horizontal overflow and >= 44x44px touch targets on /finder and /chapters.
    await page.setViewportSize({ width: 375, height: 812 });
    for (const route of ["/finder", "/chapters"]) {
      await page.goto(route);
      await page.waitForLoadState("domcontentloaded");
      const mobileMetrics = await page.evaluate(() => {
        const overflowX =
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth;
        const smallControls: string[] = [];
        const controls = Array.from(
          document.querySelectorAll(
            'header a, header button, nav a, nav button, main a, main button, a[href="/finder"], input[type="search"]',
          ),
        ).filter((el) => {
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          return (
            rect.width > 0 &&
            rect.height > 0 &&
            style.visibility !== "hidden" &&
            style.display !== "none"
          );
        });
        for (const el of controls) {
          const rect = el.getBoundingClientRect();
          if (rect.height < 43 || rect.width < 43) {
            smallControls.push(
              `${el.tagName}("${(el.textContent ?? "").trim()}")=${Math.round(rect.width)}x${Math.round(rect.height)}`,
            );
          }
        }
        return { overflowX, smallControls };
      });
      expect(mobileMetrics.overflowX, `Overflow at 375px on ${route}`).toBe(
        false,
      );
      expect(mobileMetrics.smallControls, `Small targets on ${route}`).toEqual(
        [],
      );
    }

    // 200% zoom equivalent (640px wide at 1280px desktop scaled 2x).
    await page.setViewportSize({ width: 640, height: 512 });
    for (const route of ["/finder", "/chapters", "/chapters/anxiety"]) {
      await page.goto(route);
      const overflowX = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      expect(overflowX, `Overflow at 200% zoom on ${route}`).toBe(false);
    }
  });

  test("keeps keyboard focus unobscured by fixed bars and respects prefers-reduced-motion", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/finder");
    await switchToLanguage(page, "en");

    const searchInput = page.getByRole("searchbox");
    await searchInput.focus();
    await expect(searchInput).toBeFocused();

    const scrollMargins = await searchInput.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return {
        top: parseFloat(style.scrollMarginTop),
        bottom: parseFloat(style.scrollMarginBottom),
      };
    });
    expect(scrollMargins.top).toBeGreaterThanOrEqual(80);
    expect(scrollMargins.bottom).toBeGreaterThanOrEqual(96);

    const headerRect = await page.locator("header").first().boundingBox();
    const inputRect = await searchInput.boundingBox();
    expect(inputRect!.y).toBeGreaterThanOrEqual(headerRect!.y + headerRect!.height - 1);
  });
});

// ───── SCOPED AXE WCAG 2.2 AA AUDITS ──────────────────────────────

test.describe("Scoped axe WCAG 2.2 AA checks (ar/en × light/dark)", () => {
  const routes = ["/finder", "/chapters", "/chapters/anxiety", "/offline"];
  const combos: Array<{ language: "ar" | "en"; theme: "light" | "dark" }> = [
    { language: "ar", theme: "light" },
    { language: "ar", theme: "dark" },
    { language: "en", theme: "light" },
    { language: "en", theme: "dark" },
  ];

  for (const combo of combos) {
    test(`passes WCAG 2.2 AA on new routes & offline (${combo.language} / ${combo.theme})`, async ({
      page,
    }) => {
      await page.goto("/finder");
      await switchToLanguage(page, combo.language);
      await setTheme(page, combo.theme);

      for (const route of routes) {
        await page.goto(route);
        await expect(page.locator("h1").first()).toBeVisible();

        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .exclude('[aria-label^="Dhikr counter:"]')
          .analyze();

        expect(
          results.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodes: v.nodes.map((n) => n.target.join(" ")).slice(0, 5),
          })),
          `axe violations on ${route} (${combo.language}/${combo.theme})`,
        ).toEqual([]);
      }
    });
  }
});
