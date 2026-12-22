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

// ───── CONSTANTS ──────────────────────────────

const ARABIC_DIACRITICS_REGEX =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;

export const GRADE_BADGE_STYLES: Record<TGradeVariant, string> = {
  sahih:
    "bg-[#DCFCE7] text-[#166534] border-[#86EFAC] dark:bg-[#052E16] dark:text-[#86EFAC] dark:border-[#166534]",
  hasan:
    "bg-[#DBEAFE] text-[#1E40AF] border-[#93C5FD] dark:bg-[#172554] dark:text-[#93C5FD] dark:border-[#1E40AF]",
  other:
    "bg-[#F4F4F5] text-[#52525B] border-[#D4D4D8] dark:bg-[#27272A] dark:text-[#D4D4D8] dark:border-[#52525B]",
};

export const CITATION_LABELS = {
  ar: {
    title: {
      virtue_and_source: "الثواب والمصدر",
      virtue: "الثواب",
      source: "المصدر",
    },
    description: {
      virtue_and_source: "ثواب الذكر وتفاصيل تخريج الحديث",
      virtue: "ثواب وفضل هذا الذكر",
      source: "تفاصيل تخريج ومصدر هذا الذكر",
    },
    row: {
      narrator: "الراوي",
      book: "الكتاب",
      hadithNumber: "رقم الحديث",
      grade: "الدرجة",
      hisnNumber: "رقم حصن المسلم",
    },
    link: {
      viewSource: "عرض المصدر",
      newTabSuffix: " (يفتح في نافذة جديدة)",
    },
    close: "إغلاق",
    trigger: {
      openPrefix: "عرض التفاصيل: ",
    },
    empty: {
      adhkar: "لا توجد أذكار لعرضها حالياً",
    },
    error: {
      heading: "تعذّر تحميل الأذكار",
      body: "حدث خطأ أثناء تحميل الأذكار. يرجى المحاولة مرة أخرى.",
      retry: "إعادة المحاولة",
    },
  },
  en: {
    title: {
      virtue_and_source: "Virtue & Source",
      virtue: "Virtue",
      source: "Source",
    },
    description: {
      virtue_and_source: "Virtue and hadith citation details for this dhikr",
      virtue: "Virtue and reward for this dhikr",
      source: "Hadith citation and source details for this dhikr",
    },
    row: {
      narrator: "Narrator",
      book: "Book",
      hadithNumber: "Hadith number",
      grade: "Grade",
      hisnNumber: "Hisn al-Muslim number",
    },
    link: {
      viewSource: "View source",
      newTabSuffix: " (opens in new tab)",
    },
    close: "Close",
    trigger: {
      openPrefix: "View details: ",
    },
    empty: {
      adhkar: "No adhkar to show right now",
    },
    error: {
      heading: "Could not load adhkar",
      body: "Something went wrong while loading the adhkar. Please try again.",
      retry: "Try again",
    },
  },
} as const;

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
  const sourceUrl = sanitizeSourceUrl(input.source_url);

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

  const hasCitationSection = Boolean(
    narrator || sourceBook || hadithNumber || grade || hisnNumber || sourceUrl,
  );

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
