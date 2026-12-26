"use client";

import Dhikr from "@/components/Dhikr";
import FinderNoticeBanner, {
  type TFinderNoticeIcon,
  type TFinderNoticeVariant,
} from "@/components/FinderNoticeBanner";
import { Skeleton } from "@/components/ui/skeleton";
import { MAX_QUERY_CODE_POINTS } from "@/constants/dhikr-finder";
import {
  FINDER_DAILY_LINKS,
  FINDER_ERROR_MESSAGES,
  FINDER_UI_LABELS,
  QUICK_SITUATION_CHIPS,
} from "@/constants/dhikr-finder-ui";
import type {
  IFinderResponse,
  IFinderViewState,
  IQuickSituationChip,
  TFinderErrorBucket,
  TNoticeCode,
} from "@/definitions";
import {
  buildFinderAnnouncement,
  getReasonDirection,
  requestDhikrFinder,
  resolveDisplayNotices,
  validateFinderInput,
  type TFinderAnnouncementState,
} from "@/lib/dhikr-finder/client";
import { cairo, reemKufi } from "@/lib/fonts";
import { useOnlineStatus } from "@/lib/useOnlineStatus";
import { normalizeFinderQuery } from "@/schemas/dhikr-finder";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/store/useLanguageStore";
import { BookOpen, RotateCcw, Send, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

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

const INITIAL_VIEW_STATE: IFinderViewState = {
  isLoading: false,
  lastResult: null,
  errorBucket: null,
  networkOfflineError: false,
};

function getAnnouncementState(
  state: IFinderViewState,
  isOnline: boolean,
): TFinderAnnouncementState | null {
  if (state.isLoading) return { kind: "loading" };
  if (!isOnline || state.networkOfflineError) return { kind: "offline" };
  if (state.errorBucket) return { kind: "error", bucket: state.errorBucket };

  const result = state.lastResult;
  if (!result) return null;
  if (result.status === "out_of_scope") return { kind: "out_of_scope" };
  if (result.status === "no_match") {
    return { kind: "no_match", fallback: result.fallback };
  }
  if (result.mode === "keyword_fallback") {
    return { kind: "keyword_fallback", count: result.suggestions.length };
  }
  return { kind: "grounded", count: result.suggestions.length };
}

function getErrorVariant(bucket: TFinderErrorBucket): TFinderNoticeVariant {
  if (bucket === "invalid_input" || bucket === "payload_too_large") {
    return "warning";
  }
  return "danger";
}

// ───── LOADING SKELETON ──────────────────────────────

export function FinderShellFallback() {
  return (
    <section className="w-full max-w-2xl mx-auto px-5 min-h-[calc(100dvh-10rem)] flex flex-col justify-center items-center gap-6 mt-20 pb-56 lg:pb-36">
      <div className="flex flex-col items-center gap-3">
        <Skeleton className="h-10 w-52" />
        <Skeleton className="h-5 w-72 max-w-full" />
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {[...Array(6)].map((_, index) => (
          <Skeleton key={index} className="h-11 w-28 rounded-full" />
        ))}
      </div>
      <div className="fixed inset-x-0 bottom-[68px] lg:bottom-0 px-4 sm:px-5 pb-3 lg:pb-4 pointer-events-none">
        <div className="max-w-2xl mx-auto w-full">
          <Skeleton className="h-14 w-full rounded-[28px]" />
        </div>
      </div>
    </section>
  );
}

// ───── DHIKR FINDER ──────────────────────────────

export default function DhikrFinder() {
  const { language, _hasHydrated } = useLanguageStore();
  const isOnline = useOnlineStatus();
  const searchParams = useSearchParams();

  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [viewState, setViewState] =
    useState<IFinderViewState>(INITIAL_VIEW_STATE);

  const inputRef = useRef<HTMLInputElement>(null);
  const initializedRef = useRef(false);
  const inFlightRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Pre-fill once on mount from ?q= without auto-submitting or repopulating after Clear.
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    const initialQuery = searchParams.get("q");
    if (initialQuery) {
      setQuery(initialQuery);
    }
  }, [searchParams]);

  // Abort any pending request on unmount so resolved promises never update dead state.
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Clear transient networkOfflineError on reconnect even when navigator.onLine never flipped to false.
  useEffect(() => {
    const handleOnline = () => {
      setViewState((prev) =>
        prev.networkOfflineError
          ? { ...prev, networkOfflineError: false }
          : prev,
      );
    };
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  const codePointCount = useMemo(
    () => Array.from(normalizeFinderQuery(query)).length,
    [query],
  );

  const runSearch = useCallback(
    async (rawQuery: string) => {
      if (inFlightRef.current) return;

      const labels = FINDER_UI_LABELS[language];
      const validation = validateFinderInput(rawQuery);
      if (!validation.ok) {
        if (validation.reason === "too_short") {
          setValidationError(labels.validationEmptyOrShort);
        } else if (validation.reason === "too_long") {
          setValidationError(labels.validationTooLong);
        } else {
          setValidationError(labels.validationNoLetter);
        }
        inputRef.current?.focus();
        return;
      }

      setValidationError(null);
      setSubmittedQuery(validation.normalized);

      if (!isOnline) {
        setViewState((prev) => ({
          ...prev,
          isLoading: false,
          errorBucket: null,
          networkOfflineError: true,
        }));
        return;
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      inFlightRef.current = true;

      setViewState((prev) => ({
        ...prev,
        isLoading: true,
        errorBucket: null,
        networkOfflineError: false,
      }));

      try {
        const outcome = await requestDhikrFinder(
          { query: validation.normalized, language },
          { signal: controller.signal },
        );

        if (outcome.ok) {
          setViewState({
            isLoading: false,
            lastResult: outcome.data,
            errorBucket: null,
            networkOfflineError: false,
          });
          return;
        }

        if (outcome.kind === "aborted") {
          return;
        }

        if (outcome.kind === "offline") {
          setViewState((prev) => ({
            ...prev,
            isLoading: false,
            errorBucket: null,
            networkOfflineError: true,
          }));
          return;
        }

        setViewState({
          isLoading: false,
          lastResult: null,
          errorBucket: outcome.bucket,
          networkOfflineError: false,
        });
      } finally {
        inFlightRef.current = false;
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      }
    },
    [isOnline, language],
  );

  if (!_hasHydrated) {
    return <FinderShellFallback />;
  }

  const labels = FINDER_UI_LABELS[language];
  const isRtl = language === "ar";
  const showOfflineBanner = !isOnline || viewState.networkOfflineError;
  const result: IFinderResponse | null = viewState.lastResult;
  const displayNotices = result
    ? resolveDisplayNotices(result.notices, language)
    : [];
  const announcementState = getAnnouncementState(viewState, isOnline);
  const announcement = announcementState
    ? buildFinderAnnouncement(announcementState, language)
    : "";
  const isOverLimit = codePointCount > MAX_QUERY_CODE_POINTS;
  const showResetButton =
    viewState.isLoading || viewState.errorBucket !== null || result !== null;
  const hasThreadContent = showResetButton || showOfflineBanner;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runSearch(query);
  };

  const handleClear = () => {
    setQuery("");
    setValidationError(null);
    inputRef.current?.focus();
  };

  const handleResetFinder = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    inFlightRef.current = false;
    setQuery("");
    setSubmittedQuery(null);
    setValidationError(null);
    setViewState(INITIAL_VIEW_STATE);
    inputRef.current?.focus();
  };

  const handleChipClick = (chip: IQuickSituationChip) => {
    if (!isOnline || viewState.isLoading || inFlightRef.current) return;
    const chipQuery = chip.query[language];
    setQuery(chipQuery);
    setValidationError(null);
    void runSearch(chipQuery);
  };

  const handleRetry = () => {
    void runSearch(query);
  };

  return (
    <section
      dir={isRtl ? "rtl" : "ltr"}
      className={cn(
        cairo.className,
        "w-full max-w-2xl mx-auto px-5 min-h-[calc(100dvh-10rem)] flex flex-col mt-20 pb-56 lg:pb-36",
        hasThreadContent ? "justify-start gap-5 pt-4" : "justify-center gap-6",
      )}
    >
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {announcement}
      </div>

      {!hasThreadContent ? (
        <header className="flex flex-col items-center gap-5 text-center py-6">
          <div className="flex flex-col gap-2">
            <h1
              className={cn(
                reemKufi.className,
                "text-3xl sm:text-4xl font-bold text-translation-accent tracking-tight",
              )}
            >
              {labels.pageTitle}
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground max-w-md mx-auto">
              {labels.pageSubtitle}
            </p>
          </div>

          <div
            aria-label={labels.chipsHeading}
            className="flex flex-wrap items-center justify-center gap-2 pt-1"
          >
            {QUICK_SITUATION_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => handleChipClick(chip)}
                disabled={!isOnline || viewState.isLoading}
                className="min-h-[44px] min-w-[44px] px-4 py-2 rounded-full border border-border bg-secondary text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60 disabled:cursor-not-allowed transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                {chip.label[language]}
              </button>
            ))}
          </div>

          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            {labels.idleHint}
          </p>

          <Link
            href="/chapters"
            className="inline-flex items-center gap-2 min-h-[44px] min-w-[44px] px-4 py-2 rounded-full border border-border bg-background text-sm font-semibold text-foreground hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{labels.browseChapters}</span>
          </Link>
        </header>
      ) : (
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
            <div
              aria-label={labels.chipsHeading}
              className="flex flex-wrap items-center justify-center gap-2 pt-1"
            >
              {QUICK_SITUATION_CHIPS.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => handleChipClick(chip)}
                  disabled={!isOnline || viewState.isLoading}
                  className="min-h-[44px] min-w-[44px] px-4 py-2 rounded-full border border-border bg-secondary text-sm font-medium text-foreground hover:bg-muted disabled:opacity-60 disabled:cursor-not-allowed transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                >
                  {chip.label[language]}
                </button>
              ))}
            </div>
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
                onClick={handleRetry}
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
                          onClick={handleClear}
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

              <div className="flex flex-wrap items-center gap-2 pt-2">
                {QUICK_SITUATION_CHIPS.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => handleChipClick(chip)}
                    disabled={!isOnline || viewState.isLoading}
                    className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-full border border-border bg-secondary text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60 disabled:cursor-not-allowed transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  >
                    {chip.label[language]}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Fixed bottom floating pill composer (Concept A — Centered Sanctuary) */}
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
                  onClick={handleResetFinder}
                  aria-label={labels.newSearchLabel}
                  title={labels.newSearchLabel}
                  className="neumorphic flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}

              <search aria-label={labels.pageTitle} className="flex-1 min-w-0">
                <form
                  onSubmit={handleSubmit}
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
                    onChange={(event) => {
                      setQuery(event.target.value);
                      if (validationError) setValidationError(null);
                    }}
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
                      onClick={handleClear}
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
                    disabled={!isOnline || viewState.isLoading}
                    aria-busy={viewState.isLoading ? "true" : undefined}
                    aria-label={
                      viewState.isLoading
                        ? labels.submittingLabel
                        : labels.submitLabel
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
    </section>
  );
}
