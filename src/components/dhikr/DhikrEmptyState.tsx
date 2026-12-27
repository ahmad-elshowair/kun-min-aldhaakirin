"use client";

import { CITATION_LABELS } from "@/lib/citations";
import { useLanguageStore } from "@/store/useLanguageStore";
import Link from "next/link";
import { FC } from "react";

// ───── EMPTY STATE ──────────────────────────────

interface IDhikrEmptyStateProps {
  backHref?: string;
}

const DhikrEmptyState: FC<IDhikrEmptyStateProps> = ({ backHref }) => {
  const { language, _hasHydrated } = useLanguageStore();

  if (!_hasHydrated) return null;

  return (
    <section
      dir={language === "ar" ? "rtl" : "ltr"}
      className="w-full px-5 flex justify-center"
    >
      <div className="neumorphic rounded-[33px] p-8 max-w-md w-full text-center flex flex-col items-center gap-4">
        <p className="text-muted-foreground text-sm sm:text-base">
          {CITATION_LABELS[language].empty.adhkar}
        </p>
        {backHref ? (
          <Link
            href={backHref}
            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-4 text-dhikr-accent underline underline-offset-4 rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            {CITATION_LABELS[language].empty.backToChapters}
          </Link>
        ) : null}
      </div>
    </section>
  );
};

export default DhikrEmptyState;
