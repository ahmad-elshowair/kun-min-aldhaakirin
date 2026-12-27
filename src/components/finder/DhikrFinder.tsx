"use client";

import FinderComposer from "@/components/finder/FinderComposer";
import FinderQuickChips from "@/components/finder/FinderQuickChips";
import FinderResults from "@/components/finder/FinderResults";
import { Skeleton } from "@/components/ui/skeleton";
import { FINDER_UI_LABELS } from "@/constants/dhikr-finder-ui";
import type {
  IFinderResponse,
  IFinderViewState,
  IQuickSituationChip,
} from "@/definitions";
import {
  buildFinderAnnouncement,
  requestDhikrFinder,
  resolveDisplayNotices,
  validateFinderInput,
  type TFinderAnnouncementState,
} from "@/lib/dhikr-finder/client";
import { cairo, reemKufi } from "@/lib/fonts";
import { useOnlineStatus } from "@/lib/useOnlineStatus";
import { cn } from "@/lib/utils";
import { normalizeFinderQuery } from "@/schemas/dhikr-finder";
import { useLanguageStore } from "@/store/useLanguageStore";
import { BookOpen } from "lucide-react";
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

// ───── CONSTANTS & HELPERS ──────────────────────────────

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
  const showResetButton =
    viewState.isLoading || viewState.errorBucket !== null || result !== null;
  const hasThreadContent = showResetButton || showOfflineBanner;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runSearch(query);
  };

  const handleQueryChange = (value: string) => {
    setQuery(value);
    if (validationError) setValidationError(null);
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

          <FinderQuickChips
            language={language}
            disabled={!isOnline || viewState.isLoading}
            onSelect={handleChipClick}
            variant="hero"
            ariaLabel={labels.chipsHeading}
          />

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
        <FinderResults
          language={language}
          isOnline={isOnline}
          showOfflineBanner={showOfflineBanner}
          submittedQuery={submittedQuery}
          viewState={viewState}
          displayNotices={displayNotices}
          onChipClick={handleChipClick}
          onRetry={handleRetry}
          onClear={handleClear}
        />
      )}

      <FinderComposer
        language={language}
        query={query}
        codePointCount={codePointCount}
        validationError={validationError}
        isOnline={isOnline}
        isLoading={viewState.isLoading}
        showResetButton={showResetButton}
        inputRef={inputRef}
        onQueryChange={handleQueryChange}
        onSubmit={handleSubmit}
        onClear={handleClear}
        onReset={handleResetFinder}
      />
    </section>
  );
}
