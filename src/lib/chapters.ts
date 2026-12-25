import { CHAPTER_ALIASES, DAILY_CATEGORY_SLUGS } from "@/constants/chapters";
import type {
  ICategorySummary,
  IFilteredCategories,
  TDailyCategorySlug,
  TLanguage,
} from "@/definitions";

// ───── ARABIC & LATIN NORMALIZATION ──────────────────────────────

const ARABIC_DIACRITICS_REGEX = /[\u0610-\u061A\u064B-\u065F\u0670\u0640]/g;
const ARABIC_ALEF_REGEX = /[أإآٱ]/g;

export function normalizeChapterSearchText(raw: string): string {
  return raw
    .replace(ARABIC_DIACRITICS_REGEX, "")
    .replace(ARABIC_ALEF_REGEX, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// ───── CATEGORY FILTERING ──────────────────────────────

function categoryMatchesQuery(
  category: ICategorySummary,
  normalizedQuery: string,
): boolean {
  const aliases = CHAPTER_ALIASES[category.name] ?? [];
  const candidates = [
    category.title_ar,
    category.title_en,
    category.name,
    ...aliases,
  ];
  return candidates.some((candidate) =>
    normalizeChapterSearchText(candidate).includes(normalizedQuery),
  );
}

export function filterCategories(
  categories: readonly ICategorySummary[],
  rawQuery: string,
): IFilteredCategories {
  const normalizedQuery = normalizeChapterSearchText(rawQuery);
  const daily: ICategorySummary[] = [];
  const situational: ICategorySummary[] = [];

  for (const category of categories) {
    if (
      normalizedQuery !== "" &&
      !categoryMatchesQuery(category, normalizedQuery)
    ) {
      continue;
    }
    if (category.is_daily_routine) {
      daily.push(category);
    } else {
      situational.push(category);
    }
  }

  return { daily, situational };
}

// ───── SLUG, HREF & COUNT HELPERS ──────────────────────────────

const DAILY_SLUG_SET: ReadonlySet<string> = new Set(DAILY_CATEGORY_SLUGS);

export function isDailyCategorySlug(slug: string): slug is TDailyCategorySlug {
  return DAILY_SLUG_SET.has(slug);
}

export function getCategoryHref(slug: string): string {
  return isDailyCategorySlug(slug) ? `/${slug}` : `/chapters/${slug}`;
}

export function formatAdhkarCount(count: number, language: TLanguage): string {
  if (language === "en") {
    return count === 1 ? "1 dhikr" : `${count} adhkar`;
  }
  if (count === 1) {
    return "ذكر واحد";
  }
  if (count === 2) {
    return "ذكران";
  }
  if (count >= 3 && count <= 10) {
    return `${count} أذكار`;
  }
  return `${count} ذكراً`;
}

// ───── NAVIGATION ACTIVE MATCHER ──────────────────────────────

export function isNavLinkActive(pathname: string, href: string): boolean {
  if (href === "/chapters") {
    return pathname === "/chapters" || pathname.startsWith("/chapters/");
  }
  return pathname === href;
}
