"use client";

import Link from "next/link";
import { TLanguage } from "@/definitions";
import { useLanguageStore } from "@/store/useLanguageStore";

const offlineCopy: Record<
  TLanguage,
  { heading: string; description: string; home: string }
> = {
  ar: {
    heading: "أنت غير متصل بالإنترنت ⛔",
    description:
      "هذه الصفحة غير محفوظة على جهازك بعد. أعد الاتصال بالإنترنت وقم بزيارتها مرة واحدة لتعمل دون اتصال بعد ذلك.",
    home: "الرئيسية",
  },
  en: {
    heading: "You are offline ⛔",
    description:
      "This page isn't saved on your device yet. Reconnect and visit it once — and it will work offline after that.",
    home: "Home",
  },
};

export default function OfflineContent() {
  const { language, _hasHydrated } = useLanguageStore();
  const currentLanguage: TLanguage = _hasHydrated ? language : "ar";
  const copy = offlineCopy[currentLanguage];

  return (
    <section className="w-full min-h-screen flex flex-col items-center justify-center gap-6 text-center px-5 py-20">
      <h1 className="text-2xl font-bold">{copy.heading}</h1>
      <p className="text-muted-foreground max-w-md">{copy.description}</p>
      <Link href="/" className="text-orange-500 underline">
        {copy.home}
      </Link>
    </section>
  );
}
