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
import { BookOpen, RotateCcw, Search, Sparkles, X } from "lucide-react";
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
    <section className="w-full max-w-3xl px-5 flex flex-col gap-6 mt-24 mb-24 lg:mb-12">
      <div className="flex flex-col items-center gap-3">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-5 w-72 max-w-full" />
      </div>
      <Skeleton className="h-12 w-full rounded-xl" />
      <div className="flex flex-wrap gap-2">
        {[...Array(6)].map((_, index) => (
          <Skeleton key={index} className="h-11 w-28 rounded-full" />
        ))}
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

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runSearch(query);
  };

  const handleClear = () => {
    setQuery("");
    setValidationError(null);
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
        "w-full max-w-3xl px-5 flex flex-col gap-6 mt-24 mb-24 lg:mb-12",
      )}
    >
      <header className="flex flex-col gap-2 text-center">
        <h1
          className={cn(
            reemKufi.className,
            "text-3xl font-bold text-translation-accent tracking-tight",
          )}
        >
          {labels.pageTitle}
        </h1>
        <p className="text-sm sm:text-base text-muted-foreground max-w-xl mx-auto">
          {labels.pageSubtitle}
        </p>
      </header>

      <search aria-label={labels.pageTitle}>
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="dhikr-finder-input"
              className="text-sm font-semibold text-foreground"
            >
              {labels.searchLabel}
            </label>
            <span
              className={cn(
                "text-xs font-mono tabular-nums",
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
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 flex items-center">
              <Search
                className={cn(
                  "pointer-events-none absolute h-5 w-5 text-muted-foreground",
                  isRtl ? "right-3.5" : "left-3.5",
                )}
                aria-hidden="true"
              />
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
                  "w-full min-h-[48px] rounded-xl border border-border bg-background text-base text-foreground placeholder:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
                  isRtl ? "pr-11 pl-12" : "pl-11 pr-12",
                )}
              />
              {query !== "" ? (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label={labels.clearLabel}
                  className={cn(
                    "absolute flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-muted transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring",
                    isRtl ? "left-0.5" : "right-0.5",
                  )}
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <button
              type="submit"
              disabled={!isOnline || viewState.isLoading}
              aria-busy={viewState.isLoading ? "true" : undefined}
              className="min-h-[48px] min-w-[44px] px-6 rounded-xl bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring shrink-0"
            >
              {viewState.isLoading ? labels.submittingLabel : labels.submitLabel}
            </button>
          </div>

          {validationError ? (
            <p
              id="dhikr-finder-validation"
              role="alert"
              className="text-sm font-medium text-[#991B1B] dark:text-[#FCA5A5]"
            >
              {validationError}
            </p>
          ) : null}
        </form>
      </search>

      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-muted-foreground">
          {labels.chipsHeading}
        </h2>
        <div className="flex flex-wrap gap-2">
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
      </div>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {announcement}
      </div>

      <div
        aria-busy={viewState.isLoading ? "true" : undefined}
        className="flex flex-col gap-5"
      >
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
                        <div className="rounded-xl border border-border bg-secondary px-4 py-3 flex flex-col gap-1">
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
          </div>
        ) : !showOfflineBanner ? (
          <div className="neumorphic rounded-[24px] p-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-start">
            <p className="text-sm text-muted-foreground">{labels.idleHint}</p>
            <Link
              href="/chapters"
              className="inline-flex items-center gap-2 min-h-[44px] min-w-[44px] px-4 py-2 rounded-full border border-border bg-background text-sm font-semibold text-foreground hover:bg-muted transition-colors motion-reduce:transition-none shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{labels.browseChapters}</span>
            </Link>
          </div>
        ) : null}
      </div>
    </section>
  );
}
