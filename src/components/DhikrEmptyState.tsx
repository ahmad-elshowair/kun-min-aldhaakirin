"use client";

import { CITATION_LABELS } from "@/lib/citations";
import { useLanguageStore } from "@/store/useLanguageStore";
import { FC } from "react";

// ───── EMPTY STATE ──────────────────────────────

const DhikrEmptyState: FC = () => {
  const { language, _hasHydrated } = useLanguageStore();

  if (!_hasHydrated) return null;

  return (
    <section
      dir={language === "ar" ? "rtl" : "ltr"}
      className="w-full px-5 flex justify-center"
    >
      <div className="neumorphic rounded-[33px] p-8 max-w-md w-full text-center">
        <p className="text-muted-foreground text-sm sm:text-base">
          {CITATION_LABELS[language].empty.adhkar}
        </p>
      </div>
    </section>
  );
};

export default DhikrEmptyState;
