"use client";

import Dhikr from "@/components/dhikr/Dhikr";
import FinderNoticeBanner, {
  type TFinderNoticeIcon,
  type TFinderNoticeVariant,
} from "@/components/finder/FinderNoticeBanner";
import FinderQuickChips from "@/components/finder/FinderQuickChips";
import { Skeleton } from "@/components/ui/skeleton";
import {
  FINDER_DAILY_LINKS,
  FINDER_ERROR_MESSAGES,
  FINDER_UI_LABELS,
} from "@/constants/dhikr-finder-ui";
import type {
  IFinderResponse,
  IFinderViewState,
  INotice,
  IQuickSituationChip,
  TFinderErrorBucket,
  TLanguage,
  TNoticeCode,
} from "@/definitions";
import { getReasonDirection } from "@/lib/dhikr-finder/client";
import { BookOpen, RotateCcw, Sparkles } from "lucide-react";
import Link from "next/link";

// ───── NOTICE VISUAL MAPPING ──────────────────────────────

const NOTICE_VISUALS: Readonly<
  Record<
    TNoticeCode,
    { variant: TFinderNoticeVariant; icon: TFinderNoticeIcon }
  >
> = {
  seek_support: { variant: "danger", icon: "support" },
  out_of_scope: { variant: "danger", icon: "refusal" },
  ruling_declined: { variant: "warning", icon: "warning" },
  keyword_fallback: { variant: "warning", icon: "keyword_fallback" },
  no_match: { variant: "neutral", icon: "empty" },
};

function getErrorVariant(bucket: TFinderErrorBucket): TFinderNoticeVariant {
  if (bucket === "invalid_input" || bucket === "payload_too_large") {
    return "warning";
  }
  return "danger";
}

// ───── FINDER RESULTS ──────────────────────────────

export interface IFinderResultsProps {
  language: TLanguage;
  isOnline: boolean;
  showOfflineBanner: boolean;
  submittedQuery: string | null;
  viewState: IFinderViewState;
  displayNotices: readonly INotice[];
  onChipClick: (chip: IQuickSituationChip) => void;
  onRetry: () => void;
  onClear: () => void;
}

export default function FinderResults({
  language,
  isOnline,
  showOfflineBanner,
  submittedQuery,
  viewState,
  displayNotices,
  onChipClick,
  onRetry,
  onClear,
}: IFinderResultsProps) {
  const labels = FINDER_UI_LABELS[language];
  const result: IFinderResponse | null = viewState.lastResult;

  return (
    <div
      aria-busy={viewState.isLoading ? "true" : undefined}
      className="flex flex-col gap-5"
    >
      <h1 className="sr-only">{labels.pageTitle}</h1>

      {showOfflineBanner ? (
        <FinderNoticeBanner
          variant="warning"
          icon="offline"
          text={labels.offlineNotice}
        >
          <Link
            href="/chapters"
            className="inline-flex items-center gap-2 min-h-[44px] min-w-[44px] px-4 py-2 rounded-full border border-[#FCD34D] bg-background text-sm font-semibold text-foreground hover:bg-muted dark:border-[#92400E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{labels.browseChapters}</span>
          </Link>
          {FINDER_DAILY_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-4 py-2 rounded-full border border-[#FCD34D] bg-background text-sm font-semibold text-foreground hover:bg-muted dark:border-[#92400E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              {link.label[language]}
            </Link>
          ))}
        </FinderNoticeBanner>
      ) : null}

      {showOfflineBanner &&
      result === null &&
      !viewState.isLoading &&
      !viewState.errorBucket ? (
        <FinderQuickChips
          language={language}
          disabled={!isOnline || viewState.isLoading}
          onSelect={onChipClick}
          variant="hero"
          ariaLabel={labels.chipsHeading}
        />
      ) : null}

      {submittedQuery && (viewState.isLoading || result !== null) ? (
        <div className="flex justify-start">
          <p className="rounded-2xl border border-[#15803D]/25 bg-[#15803D]/10 px-4 py-2.5 text-sm font-medium text-foreground max-w-[85%] dark:border-[#4ADE80]/30 dark:bg-[#4ADE80]/12">
            {submittedQuery}
          </p>
        </div>
      ) : null}

      {viewState.isLoading ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm font-medium text-muted-foreground">
            {labels.loadingLabel}
          </p>
          {[...Array(2)].map((_, index) => (
            <div
              key={index}
              className="neumorphic rounded-[33px] p-5 flex flex-col gap-4"
            >
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-5/6" />
              <Skeleton className="h-11 w-32 rounded-full" />
            </div>
          ))}
        </div>
      ) : viewState.errorBucket ? (
        <FinderNoticeBanner
          variant={getErrorVariant(viewState.errorBucket)}
          icon="warning"
          text={FINDER_ERROR_MESSAGES[viewState.errorBucket][language]}
        >
          <button
            type="button"
            onClick={onRetry}
            disabled={!isOnline}
            className="inline-flex items-center gap-2 min-h-[44px] min-w-[44px] px-4 py-2 rounded-full bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 text-white text-sm font-semibold transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{labels.retryLabel}</span>
          </button>
          <Link
            href="/chapters"
            className="inline-flex items-center gap-2 min-h-[44px] min-w-[44px] px-4 py-2 rounded-full border border-border bg-background text-sm font-semibold text-foreground hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{labels.browseChapters}</span>
          </Link>
        </FinderNoticeBanner>
      ) : result ? (
        <div className="flex flex-col gap-5">
          {displayNotices.map((notice) => {
            const visual = NOTICE_VISUALS[notice.code];
            const needsNextActions =
              notice.code === "out_of_scope" || notice.code === "no_match";
            return (
              <FinderNoticeBanner
                key={notice.code}
                variant={visual.variant}
                icon={visual.icon}
                text={notice.text}
              >
                {needsNextActions ? (
                  <>
                    <button
                      type="button"
                      onClick={onClear}
                      className="inline-flex items-center gap-2 min-h-[44px] min-w-[44px] px-4 py-2 rounded-full border border-border bg-background text-sm font-semibold text-foreground hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    >
                      <RotateCcw
                        className="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{labels.rephraseLabel}</span>
                    </button>
                    <Link
                      href="/chapters"
                      className="inline-flex items-center gap-2 min-h-[44px] min-w-[44px] px-4 py-2 rounded-full border border-border bg-background text-sm font-semibold text-foreground hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    >
                      <BookOpen
                        className="h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{labels.browseChapters}</span>
                    </Link>
                  </>
                ) : null}
              </FinderNoticeBanner>
            );
          })}

          {result.mode === "grounded" &&
          result.status === "ok" &&
          result.suggestions.length > 0 ? (
            <p className="inline-flex items-center gap-2 text-sm font-semibold text-translation-accent">
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{labels.groundingHeader}</span>
            </p>
          ) : null}

          {result.suggestions.length > 0 ? (
            <ol className="flex flex-col gap-6">
              {result.suggestions.map((suggestion) => {
                const reasonDir = getReasonDirection(result.replyLanguage);
                const showReason =
                  result.mode === "grounded" && suggestion.reason !== null;

                return (
                  <li
                    key={`${suggestion.rank}-${suggestion.dhikr.id}`}
                    className="flex flex-col gap-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-6 min-w-[1.75rem] items-center justify-center rounded-full bg-muted px-2 text-xs font-mono font-semibold tabular-nums text-foreground">
                        <bdi dir="ltr">#{suggestion.rank}</bdi>
                      </span>
                    </div>
                    {showReason && suggestion.reason ? (
                      <div className="rounded-2xl border border-border bg-secondary px-4 py-3 flex flex-col gap-1">
                        <span className="text-xs font-semibold text-muted-foreground">
                          {labels.reasonLabel}
                        </span>
                        <p
                          lang={reasonDir.lang}
                          dir={reasonDir.dir}
                          className="text-sm sm:text-base font-normal text-foreground leading-relaxed"
                        >
                          {suggestion.reason}
                        </p>
                      </div>
                    ) : null}
                    <Dhikr {...suggestion.dhikr} />
                  </li>
                );
              })}
            </ol>
          ) : null}

          <FinderQuickChips
            language={language}
            disabled={!isOnline || viewState.isLoading}
            onSelect={onChipClick}
            variant="inline"
          />
        </div>
      ) : null}
    </div>
  );
}
