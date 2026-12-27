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

/** Qualified Grade pairs allowed on preserved v1 rows only. */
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

// Matches the private regex in src/lib/citations.ts.
const ARABIC_DIACRITICS_REGEX =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;

export type TGradeMode = "canonical_only" | "allow_v1_qualified";

export type TNormalizedGrade =
  | { ok: true; grade_ar: string; grade_en: string }
  | { ok: false; reason: string };

export const normalizeWhitespace = (text: string): string =>
  text.replace(/\s+/g, " ").trim();

const normalizeArabicGrade = (grade: string): string =>
  normalizeWhitespace(grade.replace(ARABIC_DIACRITICS_REGEX, ""));

const normalizeEnglishGrade = (grade: string): string =>
  normalizeWhitespace(grade).toLowerCase();

/** Validates Arabic/English Grade agreement after diacritic, case, and whitespace normalization. */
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

// Mirrors public.normalize_arabic in migration 001.
const LETTER_FOLDS: Record<string, string> = {
  أ: "ا",
  إ: "ا",
  آ: "ا",
  ٱ: "ا",
  ى: "ي",
  ة: "ه",
};

/** Exact mirror of `public.normalize_arabic`. */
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

export const compareCategoryNames = (
  a: { name: string },
  b: { name: string },
): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** Exact mirror of migration 001's `search_text`, sorting Categories by name for determinism. */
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
