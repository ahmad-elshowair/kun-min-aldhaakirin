import { expect, type Page } from "@playwright/test";

// ───── SHARED FINDER E2E FIXTURES ──────────────────────────────

export const SAMPLE_DHIKR = {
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

export const GROUNDED_RESPONSE = {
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

// ───── SHARED HELPERS ──────────────────────────────

export async function switchToLanguage(page: Page, language: "en" | "ar") {
  const toggle = page.locator('button:visible:has-text("Toggle language")');
  await expect(toggle).toBeVisible();
  await toggle.click();
  const label = language === "en" ? /English/i : /عربى/;
  const item = page.getByRole("menuitem", { name: label });
  await expect(item).toBeVisible();
  await item.click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

export async function setTheme(page: Page, theme: "light" | "dark") {
  const toggle = page.locator('button:visible:has-text("Toggle theme")');
  await expect(toggle).toBeVisible();
  await toggle.click();
  const label = theme === "light" ? /Light|نهاري/i : /Dark|لَيلِي/i;
  await page.getByRole("menuitem", { name: label }).click();
  await expect(page.locator("html")).toHaveClass(
    theme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b).*$/,
  );
}

export async function mockFinderRoute(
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
