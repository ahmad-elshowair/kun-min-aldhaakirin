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
  }
> = {
  ar: {
    heading: "أنت غير متصل بالإنترنت ⛔",
    description:
      "هذه الصفحة غير محفوظة على جهازك. صفحات الأذكار الرئيسية متاحة دون اتصال، أو يمكنك إعادة المحاولة عند عودة الاتصال.",
    retry: "إعادة المحاولة",
    home: "الرئيسية",
    morning: "أذكار الصباح",
    evening: "أذكار المساء",
  },
  en: {
    heading: "You are offline ⛔",
    description:
      "This page isn't saved on your device. All main adhkar pages work offline, or you can try again once you're back online.",
    retry: "Try Again",
    home: "Home",
    morning: "Morning",
    evening: "Evening",
  },
};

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
    <section className="w-full min-h-screen flex flex-col items-center justify-center gap-6 text-center px-5 py-20">
      <h1 className="text-2xl font-bold">{copy.heading}</h1>
      <p className="text-muted-foreground max-w-md">{copy.description}</p>
      <Button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-full bg-green-600 hover:bg-green-700 text-white px-6"
      >
        {copy.retry}
      </Button>
      <div className="flex flex-wrap items-center justify-center gap-4">
        <Link href="/" className="text-orange-500 underline">
          {copy.home}
        </Link>
        <Link href="/morning" className="text-orange-500 underline">
          {copy.morning}
        </Link>
        <Link href="/evening" className="text-orange-500 underline">
          {copy.evening}
        </Link>
      </div>
    </section>
  );
}
