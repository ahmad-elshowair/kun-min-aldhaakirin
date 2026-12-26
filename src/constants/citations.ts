import type { TGradeVariant } from "@/definitions";

// ───── CITATION CONSTANTS ──────────────────────────────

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
      backToChapters: "العودة إلى الأبواب",
    },
    error: {
      heading: "تعذّر تحميل الأذكار",
      body: "حدث خطأ أثناء تحميل الأذكار. يرجى المحاولة مرة أخرى.",
      retry: "إعادة المحاولة",
    },
    chaptersError: {
      heading: "تعذّر تحميل الأبواب",
      body: "حدث خطأ أثناء تحميل قائمة الأبواب. يرجى المحاولة مرة أخرى.",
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
      backToChapters: "Back to Chapters",
    },
    error: {
      heading: "Could not load adhkar",
      body: "Something went wrong while loading the adhkar. Please try again.",
      retry: "Try again",
    },
    chaptersError: {
      heading: "Could not load chapters",
      body: "Something went wrong while loading the chapters list. Please try again.",
      retry: "Try again",
    },
  },
} as const;
