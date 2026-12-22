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
  },
  en: {
    heading: "Intro video unavailable offline",
    description:
      "All daily adhkar pages remain available offline, or reconnect to watch the intro video.",
    morning: "Morning",
    evening: "Evening",
    prayer: "Prayer",
    sleeping: "Sleeping",
  },
};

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
          <Link href="/morning" className="text-orange-500 underline">
            {copy.morning}
          </Link>
          <Link href="/evening" className="text-orange-500 underline">
            {copy.evening}
          </Link>
          <Link href="/prayer" className="text-orange-500 underline">
            {copy.prayer}
          </Link>
          <Link href="/sleeping" className="text-orange-500 underline">
            {copy.sleeping}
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
      poster="/images/home-video-poster.png"
      crossOrigin="anonymous"
      onError={() => setHasError(true)}
      className="w-full h-full max-h-screen object-contain"
    >
      <source
        src={`${configs.supabaseUrl}/storage/v1/object/public/kun-min-aldhaakirin/videos/video%20kun%20min%20aldhaakirin.mp4`}
        type="video/mp4"
      />
      Your browser does not support the video tag.
    </video>
  );
}
