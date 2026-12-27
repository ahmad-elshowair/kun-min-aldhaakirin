import { expect } from "vitest";
import type { TCorpusValidationResult } from "../../../scripts/lib/corpus";

// ───── SHARED CORPUS FIXTURES ──────────────────────────────

export const DAILY = ["morning", "evening", "prayer", "sleeping"] as const;
export const SITUATIONAL = [
  "anxiety",
  "travel",
  "anger",
  "illness",
  "rain",
  "mosque",
  "waking_up",
  "protection",
] as const;

export type TMutableRow = Record<string, unknown>;

export const uuid = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const REVIEW = { checked_by: "fixture", checked_on: "2026-12-20" };
export const BUKHARI = { source_book_ar: "صحيح البخاري", source_book_en: "Sahih al-Bukhari" };

export function v1Row(n: number): TMutableRow {
  return {
    id: uuid(n),
    hisn_number: 100 + n,
    bless_en: null,
    narrator_ar: "أبو هريرة",
    narrator_en: "Abu Hurairah",
    ...BUKHARI,
    hadith_number: String(6000 + n),
    grade_ar: "صحيح",
    grade_en: "Sahih",
    source_url: `https://sunnah.com/bukhari:${6000 + n}`,
    situation_tags: ["morning", "صباح"],
    review: REVIEW,
  };
}

export const CITATION_FIELDS = [
  "narrator_ar",
  "narrator_en",
  "source_book_ar",
  "source_book_en",
  "hadith_number",
  "grade_ar",
  "grade_en",
  "source_url",
] as const;

/** A preserved v1 row whose Dhikr has no report with an accepted Grade: its Citation is empty, all eight fields null. */
export function uncitedV1Row(n: number): TMutableRow {
  return {
    ...v1Row(n),
    ...Object.fromEntries(CITATION_FIELDS.map((field) => [field, null])),
  };
}

export function newRow(n: number): TMutableRow {
  const category = SITUATIONAL[Math.floor((n - 1) / 4)];
  return {
    hisn_number: 200 + n,
    dhikr: "أعوذ بكلمات الله التامات من شر ما خلق",
    translation:
      "I seek refuge in the perfect words of Allah from the evil of what He has created.",
    transliteration: null,
    bless: null,
    bless_en: null,
    repeat: 1,
    audio: null,
    narrator_ar: "أبو هريرة",
    narrator_en: "Abu Hurairah",
    ...BUKHARI,
    hadith_number: String(6300 + n),
    grade_ar: "صحيح",
    grade_en: "Sahih",
    source_url: `https://sunnah.com/bukhari:${6300 + n}`,
    situation_tags: [category, "حماية"],
    memberships: [{ category, order: ((n - 1) % 4) + 1 }],
    review: REVIEW,
  };
}

/**
 * 57 v1 rows plus 4 new rows in each of the 8 Situational categories; the last
 * two v1 rows share into protection, whose floor is six linked Adhkar.
 */
export function buildValidBundle(): {
  categories: TMutableRow[];
  v1Enrichments: TMutableRow[];
  situationalAdhkar: TMutableRow[];
} {
  const v1Enrichments: TMutableRow[] = Array.from({ length: 57 }, (_, i) => v1Row(i + 1));
  [5, 6].forEach((order, k) => {
    v1Enrichments[55 + k] = { ...v1Enrichments[55 + k], situational_memberships: [{ category: "protection", order }] };
  });
  return {
    categories: [
      ...DAILY.map((name) => ({
        name,
        title_ar: "عنوان",
        title_en: "Title",
        is_daily_routine: true,
      })),
      ...SITUATIONAL.map((name) => ({
        name,
        title_ar: "عنوان",
        title_en: "Title",
        is_daily_routine: false,
      })),
    ],
    v1Enrichments,
    situationalAdhkar: Array.from({ length: 32 }, (_, i) => newRow(i + 1)),
  };
}

export const issuePaths = (result: TCorpusValidationResult): string[] =>
  result.ok ? [] : result.issues.map((issue) => `${issue.file}[${issue.index}].${issue.path}`);

export const expectIssue = (result: TCorpusValidationResult, expected: string): void => {
  expect(result.ok).toBe(false);
  expect(issuePaths(result)).toContain(expected);
};

/** Fails with every issue listed, so a rejection names what was wrong instead of only saying "not ok". */
export const expectValid = (result: TCorpusValidationResult): void => {
  expect(result.ok ? [] : result.issues.map((issue) => `${issue.file}[${issue.index}].${issue.path}: ${issue.message}`)).toEqual([]);
};
