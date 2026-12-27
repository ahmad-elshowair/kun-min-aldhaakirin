import {
  MAX_QUERY_CODE_POINTS,
  MIN_QUERY_CODE_POINTS,
} from "@/constants/dhikr-finder";
import { FINDER_ERROR_MESSAGES } from "@/constants/dhikr-finder-ui";
import { getNotice } from "@/lib/dhikr-finder/notices";
import {
  finderErrorResponseSchema,
  finderResponseSchema,
  normalizeFinderQuery,
} from "@/schemas/dhikr-finder";
import type {
  IFinderRequest,
  INotice,
  TFinderErrorBucket,
  TFinderErrorCode,
  TFinderRequestOutcome,
  TLanguage,
  TNoticeCode,
  TReplyLanguage,
} from "@/definitions";

// ───── INPUT VALIDATION ──────────────────────────────

const UNICODE_LETTER_REGEX = /\p{L}/u;

export type TValidateFinderInputResult =
  | { ok: true; normalized: string; codePointLength: number }
  | {
      ok: false;
      reason: "too_short" | "too_long" | "no_letter";
      codePointLength: number;
    };

export function validateFinderInput(raw: string): TValidateFinderInputResult {
  const normalized = normalizeFinderQuery(raw);
  const codePointLength = Array.from(normalized).length;

  if (codePointLength < MIN_QUERY_CODE_POINTS) {
    return { ok: false, reason: "too_short", codePointLength };
  }
  if (codePointLength > MAX_QUERY_CODE_POINTS) {
    return { ok: false, reason: "too_long", codePointLength };
  }
  if (!UNICODE_LETTER_REGEX.test(normalized)) {
    return { ok: false, reason: "no_letter", codePointLength };
  }

  return { ok: true, normalized, codePointLength };
}

// ───── NOTICE PRIORITY & LOCALIZATION ──────────────────────────────

const NOTICE_PRIORITY: Readonly<Record<TNoticeCode, number>> = {
  seek_support: 1,
  out_of_scope: 2,
  ruling_declined: 3,
  keyword_fallback: 4,
  no_match: 5,
};

export function sortNoticesByPriority(notices: readonly INotice[]): INotice[] {
  return [...notices].sort(
    (a, b) => NOTICE_PRIORITY[a.code] - NOTICE_PRIORITY[b.code],
  );
}

export function resolveDisplayNotices(
  notices: readonly INotice[],
  language: TLanguage,
): INotice[] {
  return sortNoticesByPriority(notices).map((notice) =>
    getNotice(notice.code, language),
  );
}

// ───── SCRIPT DIRECTION ──────────────────────────────

export interface IReasonDirection {
  lang?: "ar" | "en";
  dir: "rtl" | "ltr";
}

export function getReasonDirection(
  replyLanguage: TReplyLanguage,
): IReasonDirection {
  if (replyLanguage === "ar" || replyLanguage === "egyptian") {
    return { lang: "ar", dir: "rtl" };
  }
  if (replyLanguage === "en") {
    return { lang: "en", dir: "ltr" };
  }
  return { dir: "ltr" };
}

// ───── ERROR BUCKETING ──────────────────────────────

export function mapFinderErrorBucket(
  code: TFinderErrorCode,
): TFinderErrorBucket {
  switch (code) {
    case "invalid_input":
      return "invalid_input";
    case "payload_too_large":
      return "payload_too_large";
    case "rate_limited":
      return "rate_limited";
    case "service_unavailable":
      return "service_unavailable";
    case "forbidden_origin":
    case "method_not_allowed":
    case "unsupported_media_type":
    case "internal_error":
      return "retryable_error";
  }
}

// ───── ARIA LIVE ANNOUNCEMENTS ──────────────────────────────

export type TFinderAnnouncementState =
  | { kind: "loading" }
  | { kind: "grounded"; count: number }
  | { kind: "keyword_fallback"; count: number }
  | { kind: "no_match"; fallback: boolean }
  | { kind: "out_of_scope" }
  | { kind: "offline" }
  | { kind: "error"; bucket: TFinderErrorBucket };

export function buildFinderAnnouncement(
  state: TFinderAnnouncementState,
  language: TLanguage,
): string {
  switch (state.kind) {
    case "loading":
      return language === "en"
        ? "Searching for matching adhkar..."
        : "جاري البحث عن أذكار مطابقة...";
    case "grounded":
      if (language === "en") {
        return state.count === 1
          ? "Showing 1 suggested dhikr based on your situation."
          : `Showing ${state.count} suggested adhkar based on your situation.`;
      }
      return `تم عرض ${state.count} من الأذكار المقترحة بناءً على سؤالك.`;
    case "keyword_fallback":
      if (language === "en") {
        return state.count === 1
          ? "Smart matching is unavailable. Showing 1 verified keyword match."
          : `Smart matching is unavailable. Showing ${state.count} verified keyword matches.`;
      }
      return `المطابقة الذكية غير متاحة. تم عرض ${state.count} من نتائج البحث بالكلمات المفتاحية الموثقة.`;
    case "no_match":
      if (language === "en") {
        const base =
          "No matching adhkar found. Try different words or browse chapters.";
        return state.fallback
          ? `Smart matching is unavailable. ${base}`
          : base;
      }
      return state.fallback
        ? "المطابقة الذكية غير متاحة. لم يتم العثور على أذكار مطابقة. جرّب عبارات أخرى أو تصفّح الأبواب."
        : "لم يتم العثور على أذكار مطابقة. جرّب عبارات أخرى أو تصفّح الأبواب.";
    case "out_of_scope":
      return language === "en"
        ? "This finder only suggests authentic adhkar and cannot answer this request."
        : "يمكن لهذا الباحث اقتراح الأذكار الموثقة فقط ولا يجيب عن هذا الطلب.";
    case "offline":
      return language === "en"
        ? "You are offline. Live search is paused; cached chapters remain available."
        : "أنت غير متصل بالإنترنت. البحث المباشر متوقف مؤقتاً والأبواب المحفوظة متاحة.";
    case "error":
      return FINDER_ERROR_MESSAGES[state.bucket][language];
  }
}

// ───── API REQUEST WRAPPER ──────────────────────────────

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  return (
    signal?.aborted === true &&
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "AbortError"
  );
}

export async function requestDhikrFinder(
  input: IFinderRequest,
  options?: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<TFinderRequestOutcome> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { ok: false, kind: "offline" };
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  let response: Response;

  try {
    response = await fetchFn("/api/dhikr-finder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: options?.signal,
    });
  } catch (error: unknown) {
    if (isAbortError(error, options?.signal)) {
      return { ok: false, kind: "aborted" };
    }
    if (error instanceof TypeError) {
      return { ok: false, kind: "offline" };
    }
    return { ok: false, kind: "error", bucket: "retryable_error" };
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, kind: "error", bucket: "retryable_error" };
  }

  if (response.ok) {
    const parsed = finderResponseSchema.safeParse(body);
    if (!parsed.success) {
      return { ok: false, kind: "error", bucket: "retryable_error" };
    }
    return { ok: true, data: parsed.data };
  }

  const parsedError = finderErrorResponseSchema.safeParse(body);
  if (!parsedError.success) {
    return { ok: false, kind: "error", bucket: "retryable_error" };
  }

  return {
    ok: false,
    kind: "error",
    bucket: mapFinderErrorBucket(parsedError.data.error.code),
  };
}
