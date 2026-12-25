"use client";

import type { TLanguage } from "@/definitions";
import { CITATION_LABELS } from "@/lib/citations";
import { reemKufi } from "@/lib/fonts";
import { useLanguageStore } from "@/store/useLanguageStore";
import { useRouter } from "next/navigation";
import { startTransition } from "react";

// ───── ERROR BOUNDARY ──────────────────────────────

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { language, _hasHydrated } = useLanguageStore();
  const router = useRouter();
  const currentLanguage: TLanguage = _hasHydrated ? language : "ar";
  const labels =
    error.message === "CHAPTERS_LOAD_FAILED"
      ? CITATION_LABELS[currentLanguage].chaptersError
      : CITATION_LABELS[currentLanguage].error;

  const handleRetry = () => {
    startTransition(() => {
      router.refresh();
      reset();
    });
  };

  return (
    <section
      dir={currentLanguage === "ar" ? "rtl" : "ltr"}
      className="w-full min-h-[60vh] flex flex-col items-center justify-center gap-6 px-5"
    >
      <div className="neumorphic rounded-[33px] p-8 flex flex-col items-center gap-4 max-w-md text-center">
        <h2
          className={`${reemKufi.className} text-xl font-bold text-[#991B1B] dark:text-[#FCA5A5]`}
        >
          {labels.heading}
        </h2>
        <p className="text-muted-foreground text-sm">{labels.body}</p>
        <button
          type="button"
          onClick={handleRetry}
          className="min-h-[44px] min-w-[44px] px-6 py-2 rounded-full bg-[#15803D] hover:bg-[#166534] text-white font-semibold transition-colors duration-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          {labels.retry}
        </button>
      </div>
    </section>
  );
}
