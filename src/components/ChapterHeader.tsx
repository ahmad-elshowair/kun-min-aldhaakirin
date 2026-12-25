"use client";

import { Skeleton } from "@/components/ui/skeleton";
import type { ICategorySummary } from "@/definitions";
import { formatAdhkarCount } from "@/lib/chapters";
import { reemKufi } from "@/lib/fonts";
import { useLanguageStore } from "@/store/useLanguageStore";
import { ArrowLeft, ArrowRight, BookOpen, Clock } from "lucide-react";
import Link from "next/link";

// ───── CHAPTER HEADER ──────────────────────────────

interface IChapterHeaderProps {
  category: ICategorySummary;
}

export default function ChapterHeader({ category }: IChapterHeaderProps) {
  const { language, _hasHydrated } = useLanguageStore();

  if (!_hasHydrated) {
    return (
      <header className="w-full flex flex-col gap-4 items-center justify-center my-5 px-5">
        <Skeleton className="h-11 w-36 rounded-full" />
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-6 w-32 rounded-full" />
      </header>
    );
  }

  const isArabic = language === "ar";
  const title = isArabic ? category.title_ar : category.title_en;
  const backLabel = isArabic ? "العودة إلى الأبواب" : "Back to Chapters";
  const tagLabel = category.is_daily_routine
    ? isArabic
      ? "يومي"
      : "Daily"
    : isArabic
      ? "موقف"
      : "Situational";
  const BackIcon = isArabic ? ArrowRight : ArrowLeft;
  const TagIcon = category.is_daily_routine ? Clock : BookOpen;

  return (
    <header
      dir={isArabic ? "rtl" : "ltr"}
      className="w-full flex flex-col gap-4 items-center justify-center my-5 px-5 text-center"
    >
      <Link
        href="/chapters"
        className="inline-flex items-center gap-2 min-h-[44px] min-w-[44px] px-4 rounded-full text-sm font-semibold text-dhikr-accent hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      >
        <BackIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{backLabel}</span>
      </Link>

      <h1
        className={`${reemKufi.className} text-2xl md:text-3xl font-bold text-translation-accent tracking-tight`}
      >
        {title}
      </h1>

      <div className="flex flex-wrap items-center justify-center gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-medium text-foreground">
          <TagIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{tagLabel}</span>
        </span>
        <span className="inline-flex items-center rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-foreground">
          <bdi
            dir={isArabic ? "rtl" : "ltr"}
            className="font-mono tabular-nums"
          >
            {formatAdhkarCount(category.dhikr_count, language)}
          </bdi>
        </span>
      </div>
    </header>
  );
}
