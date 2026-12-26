import {
  filterCategories,
  formatAdhkarCount,
  getCategoryHref,
  isDailyCategorySlug,
  isNavLinkActive,
  normalizeChapterSearchText,
} from "@/lib/chapters";
import type { ICategorySummary } from "@/definitions";
import { describe, expect, it } from "vitest";

// ───── FIXTURES ──────────────────────────────

const CATEGORIES: ICategorySummary[] = [
  {
    name: "morning",
    title_ar: "أذكار الصباح",
    title_en: "Morning Adhkar",
    is_daily_routine: true,
    dhikr_count: 29,
  },
  {
    name: "sleeping",
    title_ar: "أذكار النوم",
    title_en: "Sleeping Adhkar",
    is_daily_routine: true,
    dhikr_count: 11,
  },
  {
    name: "anxiety",
    title_ar: "أذكار الهم والحزن",
    title_en: "Anxiety & Distress",
    is_daily_routine: false,
    dhikr_count: 4,
  },
  {
    name: "protection",
    title_ar: "أذكار الحماية والاستعاذة",
    title_en: "Protection & Refuge",
    is_daily_routine: false,
    dhikr_count: 6,
  },
  {
    name: "travel",
    title_ar: "أذكار السفر",
    title_en: "Travel",
    is_daily_routine: false,
    dhikr_count: 1,
  },
];

// ───── normalizeChapterSearchText ──────────────────────────────

describe("normalizeChapterSearchText", () => {
  it("strips Arabic diacritics and tatweel", () => {
    expect(normalizeChapterSearchText("أَذْكَارُ الصَّـبَاحِ")).toBe(
      "اذكار الصباح",
    );
  });

  it("normalizes alef variants, alif maqsura, and taa marbuta", () => {
    expect(normalizeChapterSearchText("أ إ آ ٱ ى ة")).toBe("ا ا ا ا ي ه");
    expect(normalizeChapterSearchText("حماية")).toBe("حمايه");
  });

  it("lowercases, collapses whitespace, and trims", () => {
    expect(normalizeChapterSearchText("   Morning   ROUTINE  ")).toBe(
      "morning routine",
    );
  });
});

// ───── filterCategories ──────────────────────────────

describe("filterCategories", () => {
  it("returns grouped daily and situational categories when query is blank", () => {
    const result = filterCategories(CATEGORIES, "   ");
    expect(result.daily.map((c) => c.name)).toStrictEqual([
      "morning",
      "sleeping",
    ]);
    expect(result.situational.map((c) => c.name)).toStrictEqual([
      "anxiety",
      "protection",
      "travel",
    ]);
  });

  it("matches Arabic titles without diacritics or hamza", () => {
    const result = filterCategories(CATEGORIES, "اذكار حمايه");
    expect(result.daily).toStrictEqual([]);
    expect(result.situational.map((c) => c.name)).toStrictEqual([]);

    const protection = filterCategories(CATEGORIES, "حمايه");
    expect(protection.situational.map((c) => c.name)).toStrictEqual([
      "protection",
    ]);
  });

  it("matches cross-language curated aliases", () => {
    expect(
      filterCategories(CATEGORIES, "bedtime").daily.map((c) => c.name),
    ).toStrictEqual(["sleeping"]);
    expect(
      filterCategories(CATEGORIES, "flight").situational.map((c) => c.name),
    ).toStrictEqual(["travel"]);
    expect(
      filterCategories(CATEGORIES, "قلق").situational.map((c) => c.name),
    ).toStrictEqual(["anxiety"]);
  });

  it("returns empty groups when nothing matches", () => {
    expect(filterCategories(CATEGORIES, "zzznomatch")).toStrictEqual({
      daily: [],
      situational: [],
    });
  });
});

// ───── SLUGS, HREFS & COUNTS ──────────────────────────────

describe("isDailyCategorySlug and getCategoryHref", () => {
  it("identifies canonical daily slugs strictly", () => {
    expect(isDailyCategorySlug("morning")).toBe(true);
    expect(isDailyCategorySlug("evening")).toBe(true);
    expect(isDailyCategorySlug("prayer")).toBe(true);
    expect(isDailyCategorySlug("sleeping")).toBe(true);
    expect(isDailyCategorySlug("sleep")).toBe(false);
    expect(isDailyCategorySlug("travel")).toBe(false);
    expect(isDailyCategorySlug("Morning")).toBe(false);
  });

  it("routes daily slugs to top-level routes and situational slugs under /chapters", () => {
    expect(getCategoryHref("morning")).toBe("/morning");
    expect(getCategoryHref("sleeping")).toBe("/sleeping");
    expect(getCategoryHref("anxiety")).toBe("/chapters/anxiety");
    expect(getCategoryHref("waking_up")).toBe("/chapters/waking_up");
  });
});

describe("formatAdhkarCount", () => {
  it("formats singular and plural counts in English and Arabic", () => {
    expect(formatAdhkarCount(1, "en")).toBe("1 dhikr");
    expect(formatAdhkarCount(29, "en")).toBe("29 adhkar");
    expect(formatAdhkarCount(0, "en")).toBe("0 adhkar");
    expect(formatAdhkarCount(1, "ar")).toBe("ذكر واحد");
    expect(formatAdhkarCount(2, "ar")).toBe("ذكران");
    expect(formatAdhkarCount(4, "ar")).toBe("4 أذكار");
    expect(formatAdhkarCount(11, "ar")).toBe("11 ذكراً");
    expect(formatAdhkarCount(29, "ar")).toBe("29 ذكراً");
  });
});

describe("isNavLinkActive", () => {
  it("matches exact routes and keeps /chapters active for nested chapter slugs", () => {
    expect(isNavLinkActive("/", "/")).toBe(true);
    expect(isNavLinkActive("/morning", "/")).toBe(false);
    expect(isNavLinkActive("/morning", "/morning")).toBe(true);
    expect(isNavLinkActive("/finder", "/finder")).toBe(true);
    expect(isNavLinkActive("/chapters", "/chapters")).toBe(true);
    expect(isNavLinkActive("/chapters/anxiety", "/chapters")).toBe(true);
    expect(isNavLinkActive("/chapters/waking_up", "/chapters")).toBe(true);
    expect(isNavLinkActive("/chapters-other", "/chapters")).toBe(false);
  });
});
