import type {
  ICardSource,
  TDhikrCitationInput,
  TDialogMode,
  TGradeVariant,
  TLanguage,
  ILocalizedField,
  IResolvedDhikrCitation,
  IResolvedGrade,
} from "@/definitions";

import { CITATION_LABELS, GRADE_BADGE_STYLES } from "@/constants/citations";

export { CITATION_LABELS, GRADE_BADGE_STYLES };

// ───── CONSTANTS ──────────────────────────────

const ARABIC_DIACRITICS_REGEX =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;

// ───── NORMALIZATION & SANITIZATION ──────────────────────────────

export function normalizeOptionalText(
  value: string | null | undefined,
): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function sanitizeSourceUrl(
  raw: string | null | undefined,
): string | null {
  const trimmed = normalizeOptionalText(raw);
  if (!trimmed || !/^https:\/\//i.test(trimmed)) return null;

  // Reject empty credentials (e.g. https://:@example.com) before URL parsing drops them.
  const rawAuthority =
    trimmed.slice("https://".length).split(/[/?#]/, 1)[0] ?? "";
  if (rawAuthority.includes("@")) return null;

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname.length === 0 ||
      parsed.username !== "" ||
      parsed.password !== ""
    ) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

// ───── CLASSIFICATION & FORMATTING ──────────────────────────────

function classifySingleGrade(value: string | null): TGradeVariant | null {
  if (!value) return null;
  const normalized = value
    .replace(ARABIC_DIACRITICS_REGEX, "")
    .trim()
    .toLowerCase();

  if (normalized === "sahih" || normalized === "صحيح") return "sahih";
  if (normalized === "hasan" || normalized === "حسن") return "hasan";
  return "other";
}

export function classifyGrade(
  gradeAr: string | null | undefined,
  gradeEn: string | null | undefined,
): TGradeVariant | null {
  const arClass = classifySingleGrade(normalizeOptionalText(gradeAr));
  const enClass = classifySingleGrade(normalizeOptionalText(gradeEn));

  if (!arClass && !enClass) return null;
  if (arClass && enClass && arClass !== enClass) return "other";
  return arClass ?? enClass;
}

export function truncateVirtuePreview(text: string): string {
  const words = text.trim().split(/\s+/);
  if (words.length <= 5) return words.join(" ");
  return `${words.slice(0, 5).join(" ")}…`;
}

// ───── RESOLUTION ──────────────────────────────

function resolveLocalizedField(
  arValue: string | null | undefined,
  enValue: string | null | undefined,
  language: TLanguage,
): ILocalizedField | null {
  const ar = normalizeOptionalText(arValue);
  const en = normalizeOptionalText(enValue);
  const primary = language === "ar" ? ar : en;
  const fallback = language === "ar" ? en : ar;

  if (primary) {
    return {
      text: primary,
      lang: language,
      dir: language === "ar" ? "rtl" : "ltr",
      isFallback: false,
    };
  }

  if (fallback) {
    const fallbackLang: TLanguage = language === "ar" ? "en" : "ar";
    return {
      text: fallback,
      lang: fallbackLang,
      dir: fallbackLang === "ar" ? "rtl" : "ltr",
      isFallback: true,
    };
  }

  return null;
}

export function resolveDhikrCitation(
  input: TDhikrCitationInput,
  language: TLanguage,
): IResolvedDhikrCitation {
  const labels = CITATION_LABELS[language];

  const virtue = resolveLocalizedField(input.bless, input.bless_en, language);
  const narrator = resolveLocalizedField(
    input.narrator_ar,
    input.narrator_en,
    language,
  );
  const sourceBook = resolveLocalizedField(
    input.source_book_ar,
    input.source_book_en,
    language,
  );
  const hadithNumber = normalizeOptionalText(input.hadith_number);
  const hisnNumber =
    typeof input.hisn_number === "number" && Number.isFinite(input.hisn_number)
      ? String(input.hisn_number)
      : null;
  const explicitSourceUrl = sanitizeSourceUrl(input.source_url);

  const gradeVariant = classifyGrade(input.grade_ar, input.grade_en);
  const gradeField = resolveLocalizedField(
    input.grade_ar,
    input.grade_en,
    language,
  );
  const grade: IResolvedGrade | null =
    gradeVariant && gradeField
      ? { variant: gradeVariant, ...gradeField }
      : null;

  const hasHadithMetadata = Boolean(
    narrator || sourceBook || hadithNumber || grade || explicitSourceUrl,
  );
  const isValidHisnId =
    typeof input.hisn_number === "number" &&
    Number.isInteger(input.hisn_number) &&
    input.hisn_number > 0;
  const sourceUrl =
    explicitSourceUrl ??
    (!hasHadithMetadata && isValidHisnId
      ? `https://sunnah.com/hisn:${hisnNumber}`
      : null);

  const hasCitationSection = Boolean(hasHadithMetadata || hisnNumber);

  let dialogMode: TDialogMode | null = null;
  if (virtue && hasCitationSection) {
    dialogMode = "virtue_and_source";
  } else if (virtue) {
    dialogMode = "virtue";
  } else if (hasCitationSection) {
    dialogMode = "source";
  }

  const hasDialogContent = dialogMode !== null;
  const dialogTitle = dialogMode ? labels.title[dialogMode] : null;
  const dialogDescription = dialogMode ? labels.description[dialogMode] : null;

  const displayVirtue = normalizeOptionalText(
    language === "ar" ? input.bless : input.bless_en,
  );
  const cardTriggerLabel = displayVirtue
    ? truncateVirtuePreview(displayVirtue)
    : dialogTitle;
  const cardTriggerAriaLabel = cardTriggerLabel
    ? `${labels.trigger.openPrefix}${cardTriggerLabel}`
    : null;

  const displaySourceBook = normalizeOptionalText(
    language === "ar" ? input.source_book_ar : input.source_book_en,
  );
  const cardSource: ICardSource | null = displaySourceBook
    ? { book: displaySourceBook, hadithNumber }
    : null;

  const hasCardMetadataRow = grade !== null || cardSource !== null;

  return {
    hasDialogContent,
    dialogMode,
    dialogTitle,
    dialogDescription,
    cardTriggerLabel,
    cardTriggerAriaLabel,
    cardSource,
    hasCardMetadataRow,
    grade,
    virtue,
    narrator,
    sourceBook,
    hadithNumber,
    hisnNumber,
    sourceUrl,
    hasCitationSection,
  };
}
