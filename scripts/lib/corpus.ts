import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { sanitizeSourceUrl } from "../../src/lib/citations";

// ───── CONSTANTS ──────────────────────────────

export const DAILY_ROUTINE_CATEGORY_NAMES = [
  "morning",
  "evening",
  "prayer",
  "sleeping",
] as const;

export const CORE_SITUATIONAL_CATEGORY_NAMES = [
  "anxiety",
  "travel",
  "anger",
  "illness",
  "rain",
  "mosque",
  "waking_up",
  "protection",
] as const;

const CANONICAL_GRADES: ReadonlyArray<{ ar: string; en: string }> = [
  { ar: "صحيح", en: "Sahih" },
  { ar: "حسن", en: "Hasan" },
];

/** Qualified Grade pairs from agreeing, documented sources; allowed only on preserved v1 rows. */
export const V1_QUALIFIED_GRADE_ALLOWLIST: ReadonlyArray<{
  ar: string;
  en: string;
}> = [
  { ar: "حسن صحيح", en: "Hasan Sahih" },
  { ar: "حسن غريب صحيح", en: "Hasan Gharib Sahih" },
  { ar: "صحيح لغيره", en: "Sahih li-ghayrihi" },
  { ar: "حسن لغيره", en: "Hasan li-ghayrihi" },
  { ar: "متفق عليه", en: "Muttafaq Alayh" },
  { ar: "إسناده صحيح", en: "Sahih Isnad" },
  { ar: "إسناده حسن", en: "Hasan Isnad" },
];

/** The sunnah.com path slug of each collection the Corpus may cite. */
export const SUNNAH_SLUG_TO_BOOK: Record<string, { ar: string; en: string }> = {
  bukhari: { ar: "صحيح البخاري", en: "Sahih al-Bukhari" },
  muslim: { ar: "صحيح مسلم", en: "Sahih Muslim" },
  abudawud: { ar: "سنن أبي داود", en: "Sunan Abi Dawud" },
  tirmidhi: { ar: "جامع الترمذي", en: "Jami` at-Tirmidhi" },
  nasai: { ar: "سنن النسائي", en: "Sunan an-Nasa'i" },
  ibnmajah: { ar: "سنن ابن ماجه", en: "Sunan Ibn Majah" },
  malik: { ar: "الموطأ", en: "Muwatta Malik" },
  ahmad: { ar: "مسند أحمد", en: "Musnad Ahmad" },
  riyadussalihin: { ar: "رياض الصالحين", en: "Riyad as-Salihin" },
  adab: { ar: "الأدب المفرد", en: "Al-Adab Al-Mufrad" },
};

// ───── GRADE NORMALIZATION ──────────────────────────────

// Same range src/lib/citations.ts strips; that module keeps its regex private.
const ARABIC_DIACRITICS_REGEX =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;

export type TGradeMode = "canonical_only" | "allow_v1_qualified";

export type TNormalizedGrade =
  | { ok: true; grade_ar: string; grade_en: string }
  | { ok: false; reason: string };

const normalizeWhitespace = (text: string): string =>
  text.replace(/\s+/g, " ").trim();

const normalizeArabicGrade = (grade: string): string =>
  normalizeWhitespace(grade.replace(ARABIC_DIACRITICS_REGEX, ""));

const normalizeEnglishGrade = (grade: string): string =>
  normalizeWhitespace(grade).toLowerCase();

/**
 * Matches a Grade pair against the canonical pairs and, for preserved v1 rows
 * only, the documented qualified allowlist. Both sides must agree exactly after
 * diacritics, case, and whitespace are normalized; anything else is rejected.
 */
export function normalizeGradePair(
  gradeAr: string,
  gradeEn: string,
  mode: TGradeMode,
): TNormalizedGrade {
  const allowed =
    mode === "allow_v1_qualified"
      ? [...CANONICAL_GRADES, ...V1_QUALIFIED_GRADE_ALLOWLIST]
      : CANONICAL_GRADES;

  const match = allowed.find(
    (pair) =>
      normalizeArabicGrade(pair.ar) === normalizeArabicGrade(gradeAr) &&
      normalizeEnglishGrade(pair.en) === normalizeEnglishGrade(gradeEn),
  );

  if (!match) {
    return {
      ok: false,
      reason:
        mode === "allow_v1_qualified"
          ? "Grade pair is neither canonical (Sahih/صحيح or Hasan/حسن) nor a documented qualified pair"
          : "Grade pair must be exactly Sahih/صحيح or Hasan/حسن",
    };
  }

  return { ok: true, grade_ar: match.ar, grade_en: match.en };
}

// ───── SEARCH TEXT (MIRRORS THE SQL FUNCTIONS) ──────────────────────────────

// Same range as public.normalize_arabic in migration 001. JavaScript's \s and
// PostgreSQL's [[:space:]] agree on every character this Corpus contains.
const LETTER_FOLDS: Record<string, string> = {
  أ: "ا",
  إ: "ا",
  آ: "ا",
  ٱ: "ا",
  ى: "ي",
  ة: "ه",
};

/** Exact mirror of `public.normalize_arabic`, so a recomputed `search_text` equals what the database stores. */
export function normalizeArabic(input: string): string {
  return normalizeWhitespace(
    input
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآٱىة]/g, (letter) => LETTER_FOLDS[letter] ?? letter),
  );
}

export interface ISearchTextInput {
  dhikr: string;
  translation: string | null;
  transliteration: string | null;
  bless: string | null;
  bless_en: string | null;
  situation_tags: readonly string[];
}

export interface ISearchTextCategory {
  name: string;
  title_ar: string;
  title_en: string;
}

/** `types.name ASC`: the one order both `search_text` and the embedding input list Categories in. */
export const compareCategoryNames = (
  a: { name: string },
  b: { name: string },
): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * Exact mirror of the `search_text` composition in migration 001: the row's
 * text fields, its Situation tags, then each linked Category's name and titles.
 * Categories are sorted by name because the SQL has no ORDER BY, and a changed
 * pass-in order must never read as a content change.
 */
export function buildSearchText(
  row: ISearchTextInput,
  categories: readonly ISearchTextCategory[],
): string {
  const categoryText = [...categories]
    .sort(compareCategoryNames)
    .map(
      (category) =>
        `${category.name} ${category.title_ar} ${category.title_en}`,
    )
    .join(" ");

  const parts = [
    row.dhikr,
    row.translation,
    row.transliteration,
    row.bless,
    row.bless_en,
    row.situation_tags.join(" "),
    categoryText,
  ].filter((part) => part !== null);

  return normalizeArabic(parts.join(" "));
}

// ───── FILE & ROW TYPES ──────────────────────────────

export type TCorpusFile =
  | "categories.json"
  | "v1-enrichments.json"
  | "situational-adhkar.json";

export interface ICategory {
  name: string;
  title_ar: string;
  title_en: string;
  is_daily_routine: boolean;
}

export interface IReview {
  checked_by: string;
  checked_on: string;
}

/** The eight Citation fields every new Corpus row carries. */
export interface ICitation {
  narrator_ar: string;
  narrator_en: string;
  source_book_ar: string;
  source_book_en: string;
  hadith_number: string;
  grade_ar: string;
  grade_en: string;
  source_url: string;
}

/**
 * The Citation fields as a preserved v1 row carries them: all filled, or all
 * null while the Citation is empty, because no report with an accepted Grade
 * was found for the live Dhikr.
 */
export type TNullableCitation = { [K in keyof ICitation]: string | null };

/** One Dhikr's position inside one Category. */
export interface IMembership {
  category: string;
  order: number;
}

/** What the Corpus adds to one preserved v1 row; the v1 content itself never appears here. */
export interface IV1Enrichment extends TNullableCitation {
  id: string;
  hisn_number: number | null;
  bless_en: string | null;
  situation_tags: string[];
  situational_memberships: IMembership[];
  review: IReview;
}

export interface ISituationalDhikr extends ICitation {
  hisn_number: number;
  dhikr: string;
  translation: string;
  transliteration: string | null;
  bless: string | null;
  bless_en: string | null;
  repeat: number;
  audio: null;
  situation_tags: string[];
  memberships: IMembership[];
  review: IReview;
}

export interface ICorpusBundle {
  categories: ICategory[];
  v1Enrichments: IV1Enrichment[];
  situationalAdhkar: ISituationalDhikr[];
}

export interface ICorpusIssue {
  file: TCorpusFile;
  /** The row's position in its file, or null for a file-level rule. */
  index: number | null;
  path: string;
  message: string;
}

export type TCorpusValidationResult =
  | { ok: true; bundle: ICorpusBundle }
  | { ok: false; issues: ICorpusIssue[] };

// ───── SCHEMAS ──────────────────────────────

export const reviewSchema = z
  .object({
    checked_by: z.string().trim().min(1),
    checked_on: z.iso.date(),
  })
  .strict();

const CATEGORY_NAME_REGEX = /^[a-z][a-z0-9_]*$/;

export const categorySchema = z
  .object({
    name: z.string().regex(CATEGORY_NAME_REGEX),
    title_ar: z.string().trim().min(1),
    title_en: z.string().trim().min(1),
    is_daily_routine: z.boolean(),
  })
  .strict();

/**
 * Situation tags: at least one, none blank or repeated, in ascending order so
 * two files that differ only in writing order cannot hold the same tag twice.
 * Every rule is reported on the array itself, naming the tag that broke it.
 */
const situationTagsSchema = z
  .array(z.string())
  .min(1)
  .superRefine((tags, ctx) => {
    const trimmed = tags.map((tag) => tag.trim());
    const blankIndex = trimmed.findIndex((tag) => tag === "");
    const repeated = trimmed.find((tag, i) => trimmed.indexOf(tag) !== i);
    const unsortedAt = trimmed.findIndex(
      (tag, i) => i > 0 && trimmed[i - 1] > tag,
    );

    if (blankIndex !== -1) {
      ctx.addIssue({
        code: "custom",
        message: `Situation tag ${blankIndex} is blank`,
      });
    } else if (repeated !== undefined) {
      ctx.addIssue({
        code: "custom",
        message: `Situation tag "${repeated}" is repeated`,
      });
    } else if (unsortedAt !== -1) {
      ctx.addIssue({
        code: "custom",
        message: `Situation tags are not sorted ascending: "${trimmed[unsortedAt - 1]}" comes before "${trimmed[unsortedAt]}"`,
      });
    }
  })
  .transform((tags) => tags.map((tag) => tag.trim()));

// Written where a Virtue is absent: the row must say null instead.
const PLACEHOLDER_VIRTUE_REGEX = /^(n\/a|na|none|null|-|—|…)$/i;

const virtueSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (value) => !PLACEHOLDER_VIRTUE_REGEX.test(value),
    "A placeholder is not a Virtue; use null when none is reported",
  )
  .nullable();

// The single URL parser of the app; reused so the Corpus accepts exactly what
// the citation dialog would render.
const sourceUrlSchema = z
  .string()
  .refine(
    (url) => sanitizeSourceUrl(url) !== null,
    "Must be an https URL without credentials",
  )
  .transform((url) => sanitizeSourceUrl(url) ?? url);

const citationShape = {
  narrator_ar: z.string().trim().min(1),
  narrator_en: z.string().trim().min(1),
  source_book_ar: z.string().trim().min(1),
  source_book_en: z.string().trim().min(1),
  hadith_number: z.string().trim().min(1),
  grade_ar: z.string().trim().min(1),
  grade_en: z.string().trim().min(1),
  source_url: sourceUrlSchema,
} satisfies z.ZodRawShape;

/** Every Citation field, taken from the row schema so a new field cannot miss the all-or-nothing rule on v1 rows. */
const CITATION_FIELDS = Object.keys(citationShape) as Array<keyof ICitation>;

/** The same fields on a preserved v1 row, where an empty Citation is all of them null at once. */
const emptyableCitationShape = {
  narrator_ar: citationShape.narrator_ar.nullable(),
  narrator_en: citationShape.narrator_en.nullable(),
  source_book_ar: citationShape.source_book_ar.nullable(),
  source_book_en: citationShape.source_book_en.nullable(),
  hadith_number: citationShape.hadith_number.nullable(),
  grade_ar: citationShape.grade_ar.nullable(),
  grade_en: citationShape.grade_en.nullable(),
  source_url: citationShape.source_url.nullable(),
} satisfies z.ZodRawShape;

const hisnNumberSchema = z.number().int().positive();

const membershipSchema = z
  .object({
    category: z.string().regex(CATEGORY_NAME_REGEX),
    order: z.number().int().positive(),
  })
  .strict();

// ───── CITATION RULES ──────────────────────────────

const SUNNAH_PATH_REGEX = /^\/([a-z0-9]+):([^/?#]+)$/;

const MUTTAFAQ_BOOKS: ReadonlyArray<{ ar: string; en: string }> = [
  { ar: "صحيح البخاري", en: "Sahih al-Bukhari" },
  { ar: "صحيح مسلم", en: "Sahih Muslim" },
];

const compactLatin = (text: string): string =>
  text.toLowerCase().replace(/[^a-z]/g, "");
const compactArabic = (text: string): string =>
  normalizeArabic(text).replace(/\s+/g, "");

const HISN_BOOK_NAMES = new Set(["hisnalmuslim", "fortressofthemuslim"]);
const HISN_BOOK_NAME_AR = "حصنالمسلم";

/** The Citation fields plus the Hisn number the fallback-link rule compares against. */
type TCitationRulesInput = ICitation & { hisn_number: number | null };

const sameBookAr = (
  book: { ar: string; en: string },
  row: TCitationRulesInput,
): boolean => normalizeArabic(book.ar) === normalizeArabic(row.source_book_ar);

const sameBookEn = (
  book: { ar: string; en: string },
  row: TCitationRulesInput,
): boolean =>
  normalizeWhitespace(book.en).toLowerCase() ===
  normalizeWhitespace(row.source_book_en).toLowerCase();

const sameBook = (
  book: { ar: string; en: string },
  row: TCitationRulesInput,
): boolean => sameBookAr(book, row) && sameBookEn(book, row);

/**
 * Grade agreement and the Citation↔Source link rules, as `[path, message]`
 * pairs: the Source book is the original collection, never Hisn al-Muslim; the
 * hadith number is the collection's own; and a Hisn fallback link points at
 * the row's own entry.
 */
function citationIssues(
  row: TCitationRulesInput,
  mode: TGradeMode,
): Array<[string, string]> {
  const issues: Array<[string, string]> = [];

  const grade = normalizeGradePair(row.grade_ar, row.grade_en, mode);
  if (!grade.ok) {
    issues.push(["grade_ar", grade.reason]);
  } else if (
    grade.grade_en === "Muttafaq Alayh" &&
    !MUTTAFAQ_BOOKS.some((book) => sameBook(book, row))
  ) {
    issues.push([
      "grade_en",
      "Muttafaq Alayh is a Grade only for Sahih al-Bukhari or Sahih Muslim",
    ]);
  }

  if (HISN_BOOK_NAMES.has(compactLatin(row.source_book_en))) {
    issues.push([
      "source_book_en",
      "The Source book must be the original collection, never Hisn al-Muslim",
    ]);
  }
  if (compactArabic(row.source_book_ar) === HISN_BOOK_NAME_AR) {
    issues.push([
      "source_book_ar",
      "The Source book must be the original collection, never حصن المسلم",
    ]);
  }

  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(row.source_url);
  } catch {
    return issues;
  }
  if (
    parsedUrl.hostname === "sunnah.com" ||
    parsedUrl.hostname === "www.sunnah.com"
  ) {
    const pathMatch = SUNNAH_PATH_REGEX.exec(parsedUrl.pathname);
    if (
      parsedUrl.hostname !== "sunnah.com" ||
      parsedUrl.search !== "" ||
      parsedUrl.hash !== "" ||
      !pathMatch
    ) {
      issues.push([
        "source_url",
        "A sunnah.com Source link must use the canonical https://sunnah.com/<collection>:<number> form",
      ]);
      return issues;
    }

    const slug = pathMatch[1] ?? "";
    const number = pathMatch[2] ?? "";

    if (slug === "hisn") {
      if (Number(number) !== row.hisn_number) {
        issues.push([
          "source_url",
          "A Hisn fallback link must point at this row's own Hisn number",
        ]);
      }
      if (number === row.hadith_number) {
        issues.push([
          "hadith_number",
          "Hadith number must come from the original collection, not from the Hisn entry",
        ]);
      }
    } else {
      const book = SUNNAH_SLUG_TO_BOOK[slug];
      if (!book) {
        issues.push([
          "source_url",
          `Collection "${slug}" is not one the Corpus cites`,
        ]);
      } else {
        if (!sameBookAr(book, row)) {
          issues.push([
            "source_book_ar",
            `Arabic Source book does not match the collection in the Source link (${book.ar})`,
          ]);
        }
        if (!sameBookEn(book, row)) {
          issues.push([
            "source_book_en",
            `English Source book does not match the collection in the Source link (${book.en})`,
          ]);
        }
      }
      if (number !== row.hadith_number) {
        issues.push([
          "hadith_number",
          "Hadith number must match the number in the Source link",
        ]);
      }
    }
  }

  return issues;
}

/** `"a", "b" and "c"`, so an issue message reads as a sentence. */
const quoteList = (fields: readonly string[]): string => {
  const quoted = fields.map((field) => `"${field}"`);
  const last = quoted.pop();
  return last === undefined
    ? ""
    : quoted.length > 0
      ? `${quoted.join(", ")} and ${last}`
      : last;
};

const hasCitation = (row: TNullableCitation): row is ICitation =>
  CITATION_FIELDS.every((field) => row[field] !== null);

/**
 * The Citation of a preserved v1 row, or null while it is empty: the live
 * Dhikr has no report with an accepted Grade, so the app shows no Citation.
 */
export function citationOf(row: TNullableCitation): ICitation | null {
  return hasCitation(row) ? row : null;
}

/**
 * A preserved v1 row carries a complete Citation or none at all. Some live
 * Dhikr have no report with an accepted Grade; their Citation stays empty
 * rather than cite a weak one, and a half-filled Citation would render a
 * badge beside a dead link. An empty Citation cannot carry an English Virtue,
 * which would come from the very report that was rejected.
 */
function v1CitationIssues(row: IV1Enrichment): Array<[string, string]> {
  if (hasCitation(row)) return citationIssues(row, "allow_v1_qualified");

  const issues: Array<[string, string]> = [];
  const empty = CITATION_FIELDS.filter((field) => row[field] === null);
  if (empty.length < CITATION_FIELDS.length) {
    const filled = CITATION_FIELDS.filter((field) => row[field] !== null);
    issues.push([
      empty[0] ?? "",
      `Citation is incomplete: ${quoteList(filled)} ${filled.length === 1 ? "is" : "are"} filled while ${quoteList(empty)} ${empty.length === 1 ? "is" : "are"} empty; a Citation is either complete or entirely empty`,
    ]);
  }
  if (row.bless_en !== null) {
    issues.push([
      "bless_en",
      "An English Virtue needs the verified Citation that reports it; an empty Citation cannot carry one",
    ]);
  }
  return issues;
}

const addIssues = (
  ctx: z.RefinementCtx,
  issues: ReadonlyArray<readonly [string, string]>,
): void => {
  for (const [path, message] of issues) {
    ctx.addIssue({ code: "custom", path: path === "" ? [] : [path], message });
  }
};

/** Rewrites a Grade pair to its canonical spelling once both sides have been found to agree. */
const withCanonicalGrade = <T extends TNullableCitation>(
  row: T,
  mode: TGradeMode,
): T => {
  if (row.grade_ar === null || row.grade_en === null) return row;
  const grade = normalizeGradePair(row.grade_ar, row.grade_en, mode);
  return grade.ok
    ? { ...row, grade_ar: grade.grade_ar, grade_en: grade.grade_en }
    : row;
};

export const v1EnrichmentSchema = z
  .object({
    id: z.uuid(),
    hisn_number: hisnNumberSchema.nullable(),
    bless_en: virtueSchema,
    ...emptyableCitationShape,
    situation_tags: situationTagsSchema,
    // A fresh array per row, so later passes cannot share and mutate one list.
    situational_memberships: z
      .array(membershipSchema)
      .optional()
      .transform((memberships) => memberships ?? []),
    review: reviewSchema,
  })
  .strict()
  .superRefine((row, ctx) => addIssues(ctx, v1CitationIssues(row)))
  .transform((row) =>
    withCanonicalGrade(row, "allow_v1_qualified"),
  ) satisfies z.ZodType<IV1Enrichment>;

export const situationalDhikrSchema = z
  .object({
    hisn_number: hisnNumberSchema,
    dhikr: z.string().trim().min(1),
    translation: z.string().trim().min(1),
    transliteration: z.string().trim().min(1).nullable(),
    bless: virtueSchema,
    bless_en: virtueSchema,
    repeat: z.number().int().positive(),
    audio: z.null(),
    ...citationShape,
    situation_tags: situationTagsSchema,
    memberships: z.array(membershipSchema).min(1),
    review: reviewSchema,
  })
  .strict()
  .superRefine((row, ctx) =>
    addIssues(ctx, [
      ...citationIssues(row, "canonical_only"),
      ...(row.bless === null && row.bless_en !== null
        ? [
            [
              "bless_en",
              "An English Virtue needs the Arabic Virtue it translates",
            ] as [string, string],
          ]
        : []),
    ]),
  )
  .transform((row) =>
    withCanonicalGrade(row, "canonical_only"),
  ) satisfies z.ZodType<ISituationalDhikr>;

export const corpusBundleSchema = z
  .object({
    categories: z.array(categorySchema),
    v1Enrichments: z.array(v1EnrichmentSchema),
    situationalAdhkar: z.array(situationalDhikrSchema),
  })
  .strict() satisfies z.ZodType<ICorpusBundle>;

// ───── CORPUS VALIDATION ──────────────────────────────

/** One record per live v1 row: 56 linked to a Daily-routine Category and one uncategorized. */
export const V1_ROW_COUNT = 57;

/** Newly added Adhkar the Corpus must hold overall, whichever Categories they sit in. */
export const MIN_NEW_ADHKAR = 24;

/** Fewer Adhkar than this across both files means a Category was emptied while still passing its own minimum. */
export const MIN_UNIQUE_ADHKAR = V1_ROW_COUNT + MIN_NEW_ADHKAR;

/**
 * What each Situational Category must hold: the product minimum of three newly
 * added Adhkar and four linked in all (new rows plus preserved v1 rows)
 * wherever Hisn al-Muslim holds that many reports with an accepted Grade, and
 * the book's own size where it does not. The owner accepted the smaller
 * Categories over citing a weak report or padding one with a loose fit.
 */
export const SITUATIONAL_CATEGORY_MINIMUMS: Readonly<
  Record<
    (typeof CORE_SITUATIONAL_CATEGORY_NAMES)[number],
    { newAdhkar: number; linked: number }
  >
> = {
  anxiety: { newAdhkar: 3, linked: 4 },
  travel: { newAdhkar: 3, linked: 4 },
  anger: { newAdhkar: 0, linked: 1 },
  illness: { newAdhkar: 3, linked: 3 },
  rain: { newAdhkar: 3, linked: 4 },
  mosque: { newAdhkar: 3, linked: 3 },
  waking_up: { newAdhkar: 2, linked: 2 },
  protection: { newAdhkar: 1, linked: 6 },
};

// The shape is checked loosely first, so one malformed file still yields
// issues for every other file instead of a single opaque type error.
const bundleShapeSchema = z.object({
  categories: z.array(z.unknown()),
  v1Enrichments: z.array(z.unknown()),
  situationalAdhkar: z.array(z.unknown()),
});

const FILE_BY_KEY = {
  categories: "categories.json",
  v1Enrichments: "v1-enrichments.json",
  situationalAdhkar: "situational-adhkar.json",
} as const satisfies Record<
  keyof z.infer<typeof bundleShapeSchema>,
  TCorpusFile
>;

const describeZodIssue = (issue: z.core.$ZodIssue): string =>
  issue.code === "invalid_type" && /received undefined/.test(issue.message)
    ? "Required"
    : issue.message;

interface IParsedFile<T> {
  rows: T[];
  issues: ICorpusIssue[];
}

function parseRows<T>(
  file: TCorpusFile,
  rawRows: readonly unknown[],
  schema: z.ZodType<T>,
): IParsedFile<T> {
  const rows: T[] = [];
  const issues: ICorpusIssue[] = [];

  rawRows.forEach((rawRow, index) => {
    const parsed = schema.safeParse(rawRow);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        // A strict object reports every unknown field in one issue; split it so each field is named.
        if (issue.code === "unrecognized_keys") {
          issues.push(
            ...issue.keys.map((key) => ({
              file,
              index,
              path: key,
              message: `Unknown field "${key}"`,
            })),
          );
          continue;
        }
        issues.push({
          file,
          index,
          path: issue.path.map(String).join("."),
          message: describeZodIssue(issue),
        });
      }
      return;
    }
    rows.push(parsed.data);
  });

  return { rows, issues };
}

function shapeIssues(error: z.ZodError): ICorpusIssue[] {
  const perKey = error.issues.filter((issue) => issue.path.length === 1);
  if (perKey.length === 0) {
    const message = describeZodIssue(
      error.issues[0] ?? {
        code: "custom",
        path: [],
        message: "Corpus must be an object holding three arrays",
      },
    );
    return Object.values(FILE_BY_KEY).map((file) => ({
      file,
      index: null,
      path: "",
      message,
    }));
  }
  return perKey.map((issue) => ({
    file: FILE_BY_KEY[issue.path[0] as keyof typeof FILE_BY_KEY],
    index: null,
    path: "",
    message: describeZodIssue(issue),
  }));
}

function categoryIssues(categories: readonly ICategory[]): ICorpusIssue[] {
  const issues: ICorpusIssue[] = [];
  const categoriesByName = new Map<
    string,
    { category: ICategory; index: number }
  >();

  categories.forEach((category, index) => {
    if (categoriesByName.has(category.name)) {
      issues.push({
        file: "categories.json",
        index,
        path: "name",
        message: `Category "${category.name}" is declared more than once`,
      });
      return;
    }
    categoriesByName.set(category.name, { category, index });
  });

  const canonicalNames: string[] = [
    ...DAILY_ROUTINE_CATEGORY_NAMES,
    ...CORE_SITUATIONAL_CATEGORY_NAMES,
  ];
  for (const [name, entry] of categoriesByName) {
    if (canonicalNames.includes(name)) continue;
    issues.push({
      file: "categories.json",
      index: entry.index,
      path: "name",
      message: `Category "${name}" is not part of the canonical twelve`,
    });
  }

  const checkFlag = (name: string, expected: boolean, kind: string): void => {
    const declared = categoriesByName.get(name);
    if (!declared) {
      issues.push({
        file: "categories.json",
        index: null,
        path: "name",
        message: `${kind} Category "${name}" is missing`,
      });
    } else if (declared.category.is_daily_routine !== expected) {
      issues.push({
        file: "categories.json",
        index: declared.index,
        path: "is_daily_routine",
        message: `Category "${name}" is a ${kind} Category, so is_daily_routine must be ${expected}`,
      });
    }
  };
  for (const name of DAILY_ROUTINE_CATEGORY_NAMES) {
    checkFlag(name, true, "Daily-routine");
  }
  for (const name of CORE_SITUATIONAL_CATEGORY_NAMES) {
    checkFlag(name, false, "Situational");
  }

  return issues;
}

function v1IdentityIssues(
  v1Enrichments: readonly IV1Enrichment[],
): ICorpusIssue[] {
  const issues: ICorpusIssue[] = [];
  if (v1Enrichments.length !== V1_ROW_COUNT) {
    issues.push({
      file: "v1-enrichments.json",
      index: null,
      path: "",
      message: `Expected exactly ${V1_ROW_COUNT} enrichment records, one per live v1 row (found ${v1Enrichments.length})`,
    });
  }

  const seenIds = new Set<string>();
  v1Enrichments.forEach((row, index) => {
    if (seenIds.has(row.id)) {
      issues.push({
        file: "v1-enrichments.json",
        index,
        path: "id",
        message: "This live row is enriched more than once",
      });
      return;
    }
    seenIds.add(row.id);
  });

  return issues;
}

function hisnNumberIssues(
  v1Enrichments: readonly IV1Enrichment[],
  situationalAdhkar: readonly ISituationalDhikr[],
): ICorpusIssue[] {
  const issues: ICorpusIssue[] = [];
  const seenHisnNumbers = new Set<number>();

  const check = (
    file: TCorpusFile,
    index: number,
    hisnNumber: number | null,
  ): void => {
    if (hisnNumber === null) return;
    if (seenHisnNumbers.has(hisnNumber)) {
      issues.push({
        file,
        index,
        path: "hisn_number",
        message: `Hisn number ${hisnNumber} is already used by another row`,
      });
      return;
    }
    seenHisnNumbers.add(hisnNumber);
  };

  v1Enrichments.forEach((row, index) =>
    check("v1-enrichments.json", index, row.hisn_number),
  );
  situationalAdhkar.forEach((row, index) =>
    check("situational-adhkar.json", index, row.hisn_number),
  );

  return issues;
}

function membershipAndFloorIssues(bundle: ICorpusBundle): ICorpusIssue[] {
  const issues: ICorpusIssue[] = [];
  const situationalCategoryNames = new Set(
    bundle.categories
      .filter((category) => !category.is_daily_routine)
      .map((category) => category.name),
  );

  interface ICategoryUsage {
    dhikr: Set<string>;
    orders: Set<number>;
    newAdhkar: number;
    linkedV1: number;
  }
  const usageByCategory = new Map<string, ICategoryUsage>();
  const usageOf = (category: string): ICategoryUsage => {
    const existing = usageByCategory.get(category);
    if (existing) return existing;
    const created: ICategoryUsage = {
      dhikr: new Set(),
      orders: new Set(),
      newAdhkar: 0,
      linkedV1: 0,
    };
    usageByCategory.set(category, created);
    return created;
  };

  const visitMemberships = (
    file: TCorpusFile,
    index: number,
    field: "situational_memberships" | "memberships",
    dhikrKey: string,
    memberships: readonly IMembership[],
    isNew: boolean,
  ): void => {
    memberships.forEach((membership, position) => {
      if (!situationalCategoryNames.has(membership.category)) {
        issues.push({
          file,
          index,
          path: `${field}.${position}.category`,
          message: `Category "${membership.category}" is not a declared Situational Category`,
        });
        return;
      }
      const usage = usageOf(membership.category);
      const isDuplicateDhikr = usage.dhikr.has(dhikrKey);
      if (isDuplicateDhikr) {
        issues.push({
          file,
          index,
          path: `${field}.${position}.category`,
          message: `This Dhikr is already listed in Category "${membership.category}"`,
        });
      }
      usage.dhikr.add(dhikrKey);
      if (usage.orders.has(membership.order)) {
        issues.push({
          file,
          index,
          path: `${field}.${position}.order`,
          message: `Position ${membership.order} in Category "${membership.category}" is already taken`,
        });
      }
      usage.orders.add(membership.order);
      if (!isDuplicateDhikr) {
        if (isNew) usage.newAdhkar += 1;
        else usage.linkedV1 += 1;
      }
    });
  };

  bundle.v1Enrichments.forEach((row, index) =>
    visitMemberships(
      "v1-enrichments.json",
      index,
      "situational_memberships",
      row.id,
      row.situational_memberships,
      false,
    ),
  );
  bundle.situationalAdhkar.forEach((row, index) =>
    visitMemberships(
      "situational-adhkar.json",
      index,
      "memberships",
      `new:${index}`,
      row.memberships,
      true,
    ),
  );

  for (const name of CORE_SITUATIONAL_CATEGORY_NAMES) {
    const minimum = SITUATIONAL_CATEGORY_MINIMUMS[name];
    const usage = usageOf(name);
    if (usage.newAdhkar < minimum.newAdhkar) {
      issues.push({
        file: "situational-adhkar.json",
        index: null,
        path: "",
        message: `Category "${name}" requires at least ${minimum.newAdhkar} newly added Adhkar (found ${usage.newAdhkar})`,
      });
    }
    const linked = usage.newAdhkar + usage.linkedV1;
    if (linked < minimum.linked) {
      issues.push({
        file: "situational-adhkar.json",
        index: null,
        path: "",
        message: `Category "${name}" requires at least ${minimum.linked} Adhkar in total, new plus linked v1 rows (found ${linked})`,
      });
    }
  }

  if (bundle.situationalAdhkar.length < MIN_NEW_ADHKAR) {
    issues.push({
      file: "situational-adhkar.json",
      index: null,
      path: "",
      message: `Expected at least ${MIN_NEW_ADHKAR} newly added Adhkar (found ${bundle.situationalAdhkar.length})`,
    });
  }

  const uniqueAdhkar =
    bundle.v1Enrichments.length + bundle.situationalAdhkar.length;
  if (uniqueAdhkar < MIN_UNIQUE_ADHKAR) {
    issues.push({
      file: "situational-adhkar.json",
      index: null,
      path: "",
      message: `Expected at least ${MIN_UNIQUE_ADHKAR} unique Adhkar across both files (found ${uniqueAdhkar})`,
    });
  }

  return issues;
}

/** Rules that need more than one row: the Category set, the pinned ids, Hisn numbers, memberships and minimums. */
function crossFileIssues(bundle: ICorpusBundle): ICorpusIssue[] {
  return [
    ...categoryIssues(bundle.categories),
    ...v1IdentityIssues(bundle.v1Enrichments),
    ...hisnNumberIssues(bundle.v1Enrichments, bundle.situationalAdhkar),
    ...membershipAndFloorIssues(bundle),
  ];
}

/**
 * Validates the three Corpus files together and reports every problem it can
 * find: file shape, each row on its own, then the rules that span rows. The
 * row rules run first on purpose, because a row that fails them would only
 * mislead the cross-file counts.
 */
export function validateCorpusBundle(raw: unknown): TCorpusValidationResult {
  const shape = bundleShapeSchema.safeParse(raw);
  if (!shape.success) {
    return { ok: false, issues: shapeIssues(shape.error) };
  }

  const categories = parseRows(
    "categories.json",
    shape.data.categories,
    categorySchema,
  );
  const v1Enrichments = parseRows(
    "v1-enrichments.json",
    shape.data.v1Enrichments,
    v1EnrichmentSchema,
  );
  const situationalAdhkar = parseRows(
    "situational-adhkar.json",
    shape.data.situationalAdhkar,
    situationalDhikrSchema,
  );

  const rowIssues = [
    ...categories.issues,
    ...v1Enrichments.issues,
    ...situationalAdhkar.issues,
  ];
  if (rowIssues.length > 0) {
    return { ok: false, issues: rowIssues };
  }

  const bundle: ICorpusBundle = {
    categories: categories.rows,
    v1Enrichments: v1Enrichments.rows,
    situationalAdhkar: situationalAdhkar.rows,
  };
  const issues = crossFileIssues(bundle);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, bundle };
}

/** One line per issue, in the same `file[row].field` form the validator reports. */
export function formatCorpusIssue(issue: ICorpusIssue): string {
  const row = issue.index === null ? "-" : String(issue.index);
  const field = issue.path === "" ? "" : `.${issue.path}`;
  return `${issue.file}[${row}]${field}: ${issue.message}`;
}

// ───── LOADING FROM DISK ──────────────────────────────

const CORPUS_FILES = [
  "categories.json",
  "v1-enrichments.json",
  "situational-adhkar.json",
] as const;

async function readJsonFile(filePath: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(filePath, "utf8");
  } catch (error) {
    throw new Error(
      `Could not read ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(
      `Could not parse ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Reads the three Corpus files and returns them only when they pass
 * `validateCorpusBundle`; otherwise it throws, listing every failing path so
 * one run is enough to fix the files.
 */
export async function loadCorpusFromDisk(
  corpusDir: string = resolve(process.cwd(), "data", "hisn-corpus"),
): Promise<ICorpusBundle> {
  const [categories, v1Enrichments, situationalAdhkar] = await Promise.all(
    CORPUS_FILES.map((file) => readJsonFile(join(corpusDir, file))),
  );

  const result = validateCorpusBundle({
    categories,
    v1Enrichments,
    situationalAdhkar,
  });
  if (result.ok) return result.bundle;

  throw new Error(
    `Corpus validation failed with ${result.issues.length} issue${result.issues.length === 1 ? "" : "s"}:\n` +
      result.issues.map(formatCorpusIssue).join("\n"),
  );
}
