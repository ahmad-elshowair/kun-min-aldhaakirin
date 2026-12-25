import type {
  IQuickSituationChip,
  TFinderErrorBucket,
  TLanguage,
} from "@/definitions";

// ───── QUICK-SITUATION CHIPS ──────────────────────────────

export const QUICK_SITUATION_CHIPS: readonly IQuickSituationChip[] = [
  {
    id: "anxiety",
    label: { en: "Anxiety & Distress", ar: "الهم والحزن" },
    query: {
      en: "I feel anxious and worried",
      ar: "أشعر بالقلق والهم والحزن",
    },
  },
  {
    id: "travel",
    label: { en: "Travel", ar: "السفر" },
    query: {
      en: "I am about to travel and want safe protection",
      ar: "أنا مسافر وأريد أذكار السفر والحفظ",
    },
  },
  {
    id: "anger",
    label: { en: "Anger", ar: "الغضب" },
    query: {
      en: "I feel angry and want to calm down",
      ar: "أشعر بالغضب وأريد الهدوء",
    },
  },
  {
    id: "sleeping",
    label: { en: "Sleep", ar: "النوم" },
    query: {
      en: "I am going to sleep and want bedtime adhkar",
      ar: "أستعد للنوم وأريد أذكار النوم",
    },
  },
  {
    id: "illness",
    label: { en: "Illness & Healing", ar: "المرض والشفاء" },
    query: {
      en: "I am feeling unwell and praying for healing",
      ar: "أشعر بالمرض وأرجو الشفاء",
    },
  },
  {
    id: "protection",
    label: { en: "Protection & Refuge", ar: "الحماية والاستعاذة" },
    query: {
      en: "I want adhkar for protection and seeking refuge",
      ar: "أريد أذكار الحماية والاستعاذة",
    },
  },
] as const;

// ───── FINDER ERROR BUCKET COPY ──────────────────────────────

export const FINDER_ERROR_MESSAGES: Readonly<
  Record<TFinderErrorBucket, Readonly<Record<TLanguage, string>>>
> = {
  invalid_input: {
    en: "Please enter 2 to 300 characters containing at least one letter.",
    ar: "يُرجى إدخال وصف بين حرفين و300 حرف يحتوي على حرف واحد على الأقل.",
  },
  payload_too_large: {
    en: "Your description is too long. Please shorten it to 300 characters or fewer.",
    ar: "الوصف طويل جداً. يُرجى اختصاره إلى 300 حرف أو أقل.",
  },
  rate_limited: {
    en: "Too many searches right now. Please wait a moment and try again.",
    ar: "تم إرسال عدد كبير من الطلبات. يُرجى الانتظار قليلاً ثم المحاولة مرة أخرى.",
  },
  service_unavailable: {
    en: "The finder is temporarily unavailable. You can retry or browse the verified chapters.",
    ar: "الباحث غير متاح مؤقتاً. يمكنك إعادة المحاولة أو تصفّح الأبواب الموثّقة.",
  },
  retryable_error: {
    en: "Something went wrong while finding adhkar. Please try again or browse chapters.",
    ar: "حدث خطأ غير متوقع أثناء البحث عن الأذكار. يُرجى المحاولة مجدداً أو تصفّح الأبواب.",
  },
};

// ───── FINDER UI LABELS ──────────────────────────────

export interface IFinderUiLabels {
  pageTitle: string;
  pageSubtitle: string;
  searchLabel: string;
  searchPlaceholder: string;
  clearLabel: string;
  submitLabel: string;
  submittingLabel: string;
  chipsHeading: string;
  loadingLabel: string;
  groundingHeader: string;
  reasonLabel: string;
  offlineNotice: string;
  browseChapters: string;
  retryLabel: string;
  validationEmptyOrShort: string;
  validationTooLong: string;
  validationNoLetter: string;
  characterCountLabel: (count: number, max: number) => string;
}

export const FINDER_UI_LABELS: Readonly<Record<TLanguage, IFinderUiLabels>> = {
  en: {
    pageTitle: "Dhikr Finder",
    pageSubtitle:
      "Describe how you feel or what you are going through to find verified adhkar and supplications.",
    searchLabel: "Describe your situation",
    searchPlaceholder: "e.g., I feel anxious before an exam...",
    clearLabel: "Clear situation description",
    submitLabel: "Find Adhkar",
    submittingLabel: "Finding...",
    chipsHeading: "Quick situations",
    loadingLabel: "Searching for matching adhkar...",
    groundingHeader:
      "Suggested from the verified collection (not a religious ruling)",
    reasonLabel: "Why this fits",
    offlineNotice:
      "You are offline. Live search is paused; cached chapters and daily routines remain available.",
    browseChapters: "Browse Chapters",
    retryLabel: "Try again",
    validationEmptyOrShort: "Please enter at least 2 characters.",
    validationTooLong: "Please keep your description to 300 characters or fewer.",
    validationNoLetter: "Please include at least one letter in your description.",
    characterCountLabel: (count, max) => `${count} / ${max}`,
  },
  ar: {
    pageTitle: "باحث الأذكار",
    pageSubtitle:
      "صِف حالتك أو ما تمرّ به لنقترح لك أذكاراً وأدعية موثّقة تناسب موقفك.",
    searchLabel: "صِف حالتك",
    searchPlaceholder: "مثال: أشعر بالقلق قبل الامتحان...",
    clearLabel: "مسح وصف الحالة",
    submitLabel: "ابحث عن أذكار",
    submittingLabel: "جاري البحث...",
    chipsHeading: "مواقف سريعة",
    loadingLabel: "جاري البحث عن أذكار مطابقة...",
    groundingHeader: "اقتراحات من المجموعة الموثّقة (ليست فتوى شرعية)",
    reasonLabel: "سبب الملاءمة",
    offlineNotice:
      "أنت غير متصل بالإنترنت. البحث المباشر متوقف مؤقتاً والأبواب والأذكار اليومية المحفوظة متاحة.",
    browseChapters: "تصفّح الأبواب",
    retryLabel: "إعادة المحاولة",
    validationEmptyOrShort: "يُرجى إدخال حرفين على الأقل.",
    validationTooLong: "يُرجى اختصار الوصف إلى 300 حرف أو أقل.",
    validationNoLetter: "يُرجى تضمين حرف واحد على الأقل في الوصف.",
    characterCountLabel: (count, max) => `${count} / ${max}`,
  },
};
