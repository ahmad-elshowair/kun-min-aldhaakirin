"use client";

import configs from "@/configs";
import { TLanguage } from "@/definitions";
import { useLanguageStore } from "@/store/useLanguageStore";
import Link from "next/link";
import { useState } from "react";

const fallbackCopy: Record<
  TLanguage,
  {
    heading: string;
    description: string;
    morning: string;
    evening: string;
    prayer: string;
    sleeping: string;
    chapters: string;
  }
> = {
  ar: {
    heading: "الفيديو التعريفي غير متاح دون اتصال",
    description:
      "يمكنك تصفح جميع الأذكار الآن بدون إنترنت، أو إعادة الاتصال لتشغيل الفيديو التعريفي.",
    morning: "أذكار الصباح",
    evening: "أذكار المساء",
    prayer: "أذكار الصلاة",
    sleeping: "أذكار النوم",
    chapters: "الأبواب",
  },
  en: {
    heading: "Intro video unavailable offline",
    description:
      "All daily adhkar pages remain available offline, or reconnect to watch the intro video.",
    morning: "Morning",
    evening: "Evening",
    prayer: "Prayer",
    sleeping: "Sleeping",
    chapters: "Chapters",
  },
};

const fallbackLinkClass =
  "inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-2 text-dhikr-accent underline underline-offset-4 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring";

export default function HomeVideo() {
  const { language, _hasHydrated } = useLanguageStore();
  const [hasError, setHasError] = useState(false);

  const currentLanguage: TLanguage = _hasHydrated ? language : "ar";
  const copy = fallbackCopy[currentLanguage];

  if (hasError) {
    return (
      <div
        role="region"
        aria-label={copy.heading}
        className="neumorphic rounded-[33px] p-8 max-w-md mx-5 text-center flex flex-col items-center gap-4"
      >
        <h1 className="text-xl font-bold">{copy.heading}</h1>
        <p className="text-sm text-muted-foreground">{copy.description}</p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link href="/morning" className={fallbackLinkClass}>
            {copy.morning}
          </Link>
          <Link href="/evening" className={fallbackLinkClass}>
            {copy.evening}
          </Link>
          <Link href="/prayer" className={fallbackLinkClass}>
            {copy.prayer}
          </Link>
          <Link href="/sleeping" className={fallbackLinkClass}>
            {copy.sleeping}
          </Link>
          <Link href="/chapters" className={fallbackLinkClass}>
            {copy.chapters}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <video
      controls
      controlsList="nodownload noremoteplayback"
      preload="metadata"
      width={3600}
      height={2030}
      poster="/images/home-video-poster.png"
      crossOrigin="anonymous"
      onError={() => setHasError(true)}
      className="w-full h-auto max-h-screen aspect-[3600/2030] object-contain"
    >
      <source
        src={`${configs.supabaseUrl}/storage/v1/object/public/kun-min-aldhaakirin/videos/video%20kun%20min%20aldhaakirin.mp4`}
        type="video/mp4"
      />
      Your browser does not support the video tag.
    </video>
  );
}
