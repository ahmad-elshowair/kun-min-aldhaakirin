"use client";

import { QUICK_SITUATION_CHIPS } from "@/constants/dhikr-finder-ui";
import type { IQuickSituationChip, TLanguage } from "@/definitions";
import { cn } from "@/lib/utils";

// ───── FINDER QUICK CHIPS ──────────────────────────────

export interface IFinderQuickChipsProps {
  language: TLanguage;
  disabled: boolean;
  onSelect: (chip: IQuickSituationChip) => void;
  variant?: "hero" | "inline";
  ariaLabel?: string;
}

export default function FinderQuickChips({
  language,
  disabled,
  onSelect,
  variant = "hero",
  ariaLabel,
}: IFinderQuickChipsProps) {
  const isHero = variant === "hero";

  return (
    <div
      aria-label={ariaLabel}
      className={cn(
        "flex flex-wrap items-center gap-2",
        isHero ? "justify-center pt-1" : "pt-2",
      )}
    >
      {QUICK_SITUATION_CHIPS.map((chip) => (
        <button
          key={chip.id}
          type="button"
          onClick={() => onSelect(chip)}
          disabled={disabled}
          className={cn(
            "min-h-[44px] min-w-[44px] rounded-full border border-border bg-secondary font-medium text-foreground hover:bg-muted disabled:opacity-60 disabled:cursor-not-allowed transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
            isHero ? "px-4 py-2 text-sm" : "px-3.5 py-2 text-xs",
          )}
        >
          {chip.label[language]}
        </button>
      ))}
    </div>
  );
}
