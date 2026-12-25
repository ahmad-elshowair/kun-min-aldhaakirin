"use client";

import { Skeleton } from "@/components/ui/skeleton";
import type { ICategorySummary, TLanguage } from "@/definitions";
import {
  filterCategories,
  formatAdhkarCount,
  getCategoryHref,
} from "@/lib/chapters";
import { cairo, reemKufi } from "@/lib/fonts";
import { useOnlineStatus } from "@/lib/useOnlineStatus";
import { useLanguageStore } from "@/store/useLanguageStore";
import { BookOpen, Clock, Search, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";

// ───── COPY ──────────────────────────────

const DIRECTORY_COPY = {
  ar: {
    heading: "الأبواب",
    subtitle: "تصفّح أذكارك اليومية وأذكار المواقف المختلفة",
    filterLabel: "ابحث في الأبواب",
    filterPlaceholder: "ابحث بالعربية أو الإنجليزية...",
    clearLabel: "مسح البحث",
    dailyHeading: "الأذكار اليومية",
    situationalHeading: "أبواب المواقف",
    dailyTag: "يومي",
    situationalTag: "موقف",
    emptyTitle: "لا توجد أبواب مطابقة لبحثك.",
    emptyBody: "جرّب كلمة أخرى أو امسح البحث لعرض جميع الأبواب.",
    clearButton: "مسح البحث",
    finderBridge: "جرّب الباحث عن الأذكار",
    announcementZero: "لا توجد أبواب مطابقة لبحثك.",
    announcementCount: (n: number) => `يتم عرض ${n} من الأبواب.`,
  },
  en: {
    heading: "Chapters",
    subtitle: "Browse daily routines and situational adhkar chapters",
    filterLabel: "Filter chapters",
    filterPlaceholder: "Search in Arabic or English...",
    clearLabel: "Clear filter",
    dailyHeading: "Daily Routines",
    situationalHeading: "Situational Chapters",
    dailyTag: "Daily",
    situationalTag: "Situational",
    emptyTitle: "No chapters match your filter.",
    emptyBody: "Try another word or clear the filter to view every chapter.",
    clearButton: "Clear filter",
    finderBridge: "Try Dhikr Finder",
    announcementZero: "No chapters match your filter.",
    announcementCount: (n: number) =>
      n === 1 ? "Showing 1 chapter." : `Showing ${n} chapters.`,
  },
} as const;

// ───── CATEGORY CARD ──────────────────────────────

interface ICategoryCardProps {
  category: ICategorySummary;
  language: TLanguage;
  tagLabel: string;
}

function CategoryCard({ category, language, tagLabel }: ICategoryCardProps) {
  const title = language === "ar" ? category.title_ar : category.title_en;
  const secondaryTitle =
    language === "ar" ? category.title_en : category.title_ar;
  const TagIcon = category.is_daily_routine ? Clock : BookOpen;

  return (
    <Link
      href={getCategoryHref(category.name)}
      className="neumorphic rounded-[24px] p-5 flex flex-col gap-3 min-h-[112px] transition-transform motion-reduce:transition-none hover:scale-[1.01] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          <h3 className="text-lg font-bold text-foreground leading-snug">
            {title}
          </h3>
          <span
            dir={language === "ar" ? "ltr" : "rtl"}
            className="text-sm text-muted-foreground truncate"
          >
            {secondaryTitle}
          </span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground">
          <TagIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{tagLabel}</span>
        </span>
      </div>
      <div className="mt-auto text-sm font-medium text-translation-accent">
        <bdi
          dir={language === "ar" ? "rtl" : "ltr"}
          className="font-mono tabular-nums"
        >
          {formatAdhkarCount(category.dhikr_count, language)}
        </bdi>
      </div>
    </Link>
  );
}

// ───── CHAPTERS DIRECTORY ──────────────────────────────

interface IChaptersDirectoryProps {
  categories: ICategorySummary[];
}

export default function ChaptersDirectory({
  categories,
}: IChaptersDirectoryProps) {
  const { language, _hasHydrated } = useLanguageStore();
  const isOnline = useOnlineStatus();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(
    () => filterCategories(categories, query),
    [categories, query],
  );

  if (!_hasHydrated) {
    return (
      <section className="w-full max-w-4xl px-5 flex flex-col gap-6 mt-24 mb-24 lg:mb-12">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-12 w-full rounded-full" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[...Array(6)].map((_, index) => (
            <Skeleton key={index} className="h-28 w-full rounded-[24px]" />
          ))}
        </div>
      </section>
    );
  }

  const copy = DIRECTORY_COPY[language];
  const totalMatches = filtered.daily.length + filtered.situational.length;
  const trimmedQuery = query.trim();
  const announcement =
    trimmedQuery === ""
      ? ""
      : totalMatches === 0
        ? copy.announcementZero
        : copy.announcementCount(totalMatches);

  const handleClear = () => {
    setQuery("");
    inputRef.current?.focus();
  };

  return (
    <section
      dir={language === "ar" ? "rtl" : "ltr"}
      className={`${cairo.className} w-full max-w-4xl px-5 flex flex-col gap-8 mt-24 mb-24 lg:mb-12`}
    >
      <header className="flex flex-col gap-2 text-center">
        <h1
          className={`${reemKufi.className} text-3xl font-bold text-translation-accent tracking-tight`}
        >
          {copy.heading}
        </h1>
        <p className="text-sm sm:text-base text-muted-foreground">
          {copy.subtitle}
        </p>
      </header>

      <div className="flex flex-col gap-2">
        <label htmlFor="chapters-filter-input" className="sr-only">
          {copy.filterLabel}
        </label>
        <div className="relative flex items-center">
          <Search
            className={`pointer-events-none absolute h-5 w-5 text-muted-foreground ${
              language === "ar" ? "right-4" : "left-4"
            }`}
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            id="chapters-filter-input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={copy.filterPlaceholder}
            className={`w-full min-h-[48px] rounded-full bg-background border border-border text-base text-foreground placeholder:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring ${
              language === "ar" ? "pr-12 pl-12" : "pl-12 pr-12"
            }`}
          />
          {query !== "" ? (
            <button
              type="button"
              onClick={handleClear}
              aria-label={copy.clearLabel}
              className={`absolute flex h-11 w-11 items-center justify-center rounded-full text-foreground hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring ${
                language === "ar" ? "left-1" : "right-1"
              }`}
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {announcement}
      </div>

      {totalMatches === 0 ? (
        <div className="neumorphic rounded-[33px] p-8 flex flex-col items-center gap-4 text-center">
          <p className="text-lg font-semibold text-foreground">
            {copy.emptyTitle}
          </p>
          <p className="text-sm text-muted-foreground max-w-md">
            {copy.emptyBody}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleClear}
              className="min-h-[44px] min-w-[44px] px-5 py-2 rounded-full bg-[#15803D] hover:bg-[#166534] text-white font-semibold transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              {copy.clearButton}
            </button>
            {isOnline && trimmedQuery !== "" ? (
              <Link
                href={`/finder?q=${encodeURIComponent(trimmedQuery)}`}
                className="inline-flex items-center gap-2 min-h-[44px] min-w-[44px] px-5 py-2 rounded-full border border-border bg-background text-dhikr-accent font-semibold hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{copy.finderBridge}</span>
              </Link>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-10">
          {filtered.daily.length > 0 ? (
            <section
              aria-labelledby="chapters-daily-heading"
              className="flex flex-col gap-4"
            >
              <h2
                id="chapters-daily-heading"
                className={`${reemKufi.className} text-xl font-bold text-foreground`}
              >
                {copy.dailyHeading}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {filtered.daily.map((category) => (
                  <CategoryCard
                    key={category.name}
                    category={category}
                    language={language}
                    tagLabel={copy.dailyTag}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {filtered.situational.length > 0 ? (
            <section
              aria-labelledby="chapters-situational-heading"
              className="flex flex-col gap-4"
            >
              <h2
                id="chapters-situational-heading"
                className={`${reemKufi.className} text-xl font-bold text-foreground`}
              >
                {copy.situationalHeading}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {filtered.situational.map((category) => (
                  <CategoryCard
                    key={category.name}
                    category={category}
                    language={language}
                    tagLabel={copy.situationalTag}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </section>
  );
}
