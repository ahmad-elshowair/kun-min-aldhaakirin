"use client";

import { MAX_QUERY_CODE_POINTS } from "@/constants/dhikr-finder";
import { FINDER_UI_LABELS } from "@/constants/dhikr-finder-ui";
import type { TLanguage } from "@/definitions";
import { cn } from "@/lib/utils";
import { RotateCcw, Send, X } from "lucide-react";
import type { FormEvent, RefObject } from "react";

// ───── FINDER COMPOSER ──────────────────────────────

export interface IFinderComposerProps {
  language: TLanguage;
  query: string;
  codePointCount: number;
  validationError: string | null;
  isOnline: boolean;
  isLoading: boolean;
  showResetButton: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onQueryChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClear: () => void;
  onReset: () => void;
}

export default function FinderComposer({
  language,
  query,
  codePointCount,
  validationError,
  isOnline,
  isLoading,
  showResetButton,
  inputRef,
  onQueryChange,
  onSubmit,
  onClear,
  onReset,
}: IFinderComposerProps) {
  const labels = FINDER_UI_LABELS[language];
  const isOverLimit = codePointCount > MAX_QUERY_CODE_POINTS;

  return (
    <div className="fixed inset-x-0 bottom-[68px] lg:bottom-0 z-30 pointer-events-none">
      <div className="bg-gradient-to-t from-background via-background/95 to-transparent px-4 sm:px-5 pt-8 pb-3 lg:pb-4">
        <div className="pointer-events-auto max-w-2xl mx-auto w-full flex flex-col gap-1.5">
          {validationError ? (
            <p
              id="dhikr-finder-validation"
              role="alert"
              className="mx-auto rounded-full border border-[#FCA5A5] bg-[#FEE2E2] px-4 py-1.5 text-xs sm:text-sm font-medium text-[#991B1B] dark:border-[#991B1B] dark:bg-[#450A0A] dark:text-[#FCA5A5]"
            >
              {validationError}
            </p>
          ) : null}

          <div className="flex items-center gap-2">
            {showResetButton ? (
              <button
                type="button"
                onClick={onReset}
                aria-label={labels.newSearchLabel}
                title={labels.newSearchLabel}
                className="neumorphic flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}

            <search aria-label={labels.pageTitle} className="flex-1 min-w-0">
              <form
                onSubmit={onSubmit}
                noValidate
                className="neumorphic rounded-[28px] p-1.5 sm:p-2 flex items-center gap-1.5 sm:gap-2"
              >
                <label htmlFor="dhikr-finder-input" className="sr-only">
                  {labels.searchLabel}
                </label>

                <input
                  ref={inputRef}
                  id="dhikr-finder-input"
                  type="search"
                  value={query}
                  onChange={(event) => onQueryChange(event.target.value)}
                  placeholder={labels.searchPlaceholder}
                  aria-invalid={validationError ? "true" : undefined}
                  aria-describedby={
                    validationError ? "dhikr-finder-validation" : undefined
                  }
                  className={cn(
                    "flex-1 min-w-0 min-h-[44px] bg-transparent px-3 sm:px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring rounded-full [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden [&::-ms-clear]:hidden",
                  )}
                />

                {query !== "" ? (
                  <button
                    type="button"
                    onClick={onClear}
                    aria-label={labels.clearLabel}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : null}

                <span
                  className={cn(
                    "hidden sm:inline shrink-0 px-1 text-[11px] font-mono tabular-nums",
                    isOverLimit
                      ? "text-[#991B1B] dark:text-[#FCA5A5] font-semibold"
                      : "text-muted-foreground",
                  )}
                  aria-live="off"
                >
                  <bdi dir="ltr">
                    {labels.characterCountLabel(
                      codePointCount,
                      MAX_QUERY_CODE_POINTS,
                    )}
                  </bdi>
                </span>

                <button
                  type="submit"
                  disabled={!isOnline || isLoading}
                  aria-busy={isLoading ? "true" : undefined}
                  aria-label={
                    isLoading ? labels.submittingLabel : labels.submitLabel
                  }
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 disabled:cursor-not-allowed text-white transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                >
                  <Send
                    className="h-4 w-4 rtl:-scale-x-100"
                    aria-hidden="true"
                  />
                </button>
              </form>
            </search>
          </div>

          <p className="text-[11px] leading-tight text-muted-foreground text-center">
            {labels.groundingDisclaimer}
          </p>
        </div>
      </div>
    </div>
  );
}
