import { z } from "zod";
import { sanitizeSourceUrl } from "../../src/lib/citations";
import {
  SUNNAH_SLUG_TO_BOOK,
  normalizeArabic,
  normalizeGradePair,
  normalizeWhitespace,
  type TGradeMode,
} from "./corpus-normalization";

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

/** All fields filled, or all null when no accepted-Grade report exists for a preserved v1 row. */
export type TNullableCitation = { [K in keyof ICitation]: string | null };

export interface IMembership {
  category: string;
  order: number;
}

export interface IV1Enrichment extends TNullableCitation {
  id: string;
  hisn_number: number | null;
  hisn_ref_number: number | null;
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

// Reuse the app's URL sanitizer so the Corpus matches what the citation dialog renders.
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

const CITATION_FIELDS = Object.keys(citationShape) as Array<keyof ICitation>;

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

// Enforce grade agreement, original-collection book names, and sunnah.com URL consistency.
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

export function citationOf(row: TNullableCitation): ICitation | null {
  return hasCitation(row) ? row : null;
}

// Preserved v1 rows must be either fully cited or entirely empty; an English Virtue may still translate the row's Arabic virtue.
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
    hisn_ref_number: hisnNumberSchema
      .nullable()
      .optional()
      .transform((value) => value ?? null),
    bless_en: virtueSchema,
    ...emptyableCitationShape,
    situation_tags: situationTagsSchema,
    situational_memberships: z
      .array(membershipSchema)
      .optional()
      .transform((memberships) => memberships ?? []),
    review: reviewSchema,
  })
  .strict()
  .superRefine((row, ctx) => {
    addIssues(ctx, v1CitationIssues(row));
    if (row.hisn_number !== null && row.hisn_ref_number !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["hisn_ref_number"],
        message: "Use hisn_ref_number only when hisn_number is null",
      });
    }
  })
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
