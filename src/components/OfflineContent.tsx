"use client";

import { Button } from "@/components/ui/button";
import { TLanguage } from "@/definitions";
import { useLanguageStore } from "@/store/useLanguageStore";
import Link from "next/link";
import { useEffect } from "react";

const offlineCopy: Record<
  TLanguage,
  {
    heading: string;
    description: string;
    retry: string;
    home: string;
    morning: string;
    evening: string;
    prayer: string;
    sleeping: string;
    chapters: string;
  }
> = {
  ar: {
    heading: "أنت غير متصل بالإنترنت",
    description:
      "هذه الصفحة غير محفوظة على جهازك. صفحات الأذكار والأبواب الرئيسية متاحة دون اتصال، أو يمكنك إعادة المحاولة عند عودة الاتصال.",
    retry: "إعادة المحاولة",
    home: "الرئيسية",
    morning: "أذكار الصباح",
    evening: "أذكار المساء",
    prayer: "أذكار الصلاة",
    sleeping: "أذكار النوم",
    chapters: "الأبواب",
  },
  en: {
    heading: "You are offline",
    description:
      "This page isn't saved on your device. All main adhkar and chapter pages work offline, or you can try again once you're back online.",
    retry: "Try Again",
    home: "Home",
    morning: "Morning",
    evening: "Evening",
    prayer: "Prayer",
    sleeping: "Sleeping",
    chapters: "Chapters",
  },
};

const offlineLinkClass =
  "inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-2 text-dhikr-accent underline underline-offset-4 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring";

export default function OfflineContent() {
  const { language, _hasHydrated } = useLanguageStore();
  const currentLanguage: TLanguage = _hasHydrated ? language : "ar";
  const copy = offlineCopy[currentLanguage];

  useEffect(() => {
    const handleOnline = () => {
      window.location.reload();
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, []);

  return (
    <section
      dir={currentLanguage === "ar" ? "rtl" : "ltr"}
      className="w-full min-h-screen flex flex-col items-center justify-center gap-6 text-center px-5 py-20"
    >
      <h1 className="text-2xl font-bold">{copy.heading}</h1>
      <p className="text-muted-foreground max-w-md">{copy.description}</p>
      <Button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-full min-h-[44px] min-w-[44px] bg-[#15803D] hover:bg-[#166534] text-white px-6 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      >
        {copy.retry}
      </Button>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Link href="/" className={offlineLinkClass}>
          {copy.home}
        </Link>
        <Link href="/morning" className={offlineLinkClass}>
          {copy.morning}
        </Link>
        <Link href="/evening" className={offlineLinkClass}>
          {copy.evening}
        </Link>
        <Link href="/prayer" className={offlineLinkClass}>
          {copy.prayer}
        </Link>
        <Link href="/sleeping" className={offlineLinkClass}>
          {copy.sleeping}
        </Link>
        <Link href="/chapters" className={offlineLinkClass}>
          {copy.chapters}
        </Link>
      </div>
    </section>
  );
}
