"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { reemKufi } from "@/lib/fonts";
import { useLanguageStore } from "@/store/useLanguageStore";
import Link from "next/link";

// ───── CHAPTER NOT FOUND ──────────────────────────────

const NOT_FOUND_COPY = {
  ar: {
    heading: "لم يُعثر على هذا الباب",
    body: "قد يكون الرابط غير صحيح أو لم يعد هذا الباب متاحاً. يمكنك تصفح الأبواب المتاحة أو استخدام الباحث عن الأذكار.",
    chapters: "الأبواب",
    finder: "الباحث عن الأذكار",
    home: "الرئيسية",
  },
  en: {
    heading: "Chapter not found",
    body: "This link may be incorrect or the chapter is unavailable. You can browse available chapters or use the Dhikr Finder.",
    chapters: "Chapters",
    finder: "Dhikr Finder",
    home: "Home",
  },
} as const;

const recoveryLinkClass =
  "inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-5 py-2 rounded-full border border-border bg-background text-dhikr-accent font-semibold hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring";

export default function ChapterNotFound() {
  const { language, _hasHydrated } = useLanguageStore();

  if (!_hasHydrated) {
    return (
      <section className="w-full min-h-[60vh] flex flex-col items-center justify-center px-5">
        <Skeleton className="h-56 w-full max-w-md rounded-[33px]" />
      </section>
    );
  }

  const copy = NOT_FOUND_COPY[language];

  return (
    <section
      dir={language === "ar" ? "rtl" : "ltr"}
      className="w-full min-h-[60vh] flex flex-col items-center justify-center px-5 mt-20 mb-20"
    >
      <div className="neumorphic rounded-[33px] p-8 flex flex-col items-center gap-4 max-w-md text-center">
        <h1
          className={`${reemKufi.className} text-2xl font-bold text-foreground`}
        >
          {copy.heading}
        </h1>
        <p className="text-sm text-muted-foreground">{copy.body}</p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/chapters"
            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-5 py-2 rounded-full bg-[#15803D] hover:bg-[#166534] text-white font-semibold transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            {copy.chapters}
          </Link>
          <Link href="/finder" className={recoveryLinkClass}>
            {copy.finder}
          </Link>
          <Link href="/" className={recoveryLinkClass}>
            {copy.home}
          </Link>
        </div>
      </div>
    </section>
  );
}
