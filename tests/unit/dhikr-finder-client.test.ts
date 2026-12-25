import {
  buildFinderAnnouncement,
  getReasonDirection,
  mapFinderErrorBucket,
  requestDhikrFinder,
  resolveDisplayNotices,
  sortNoticesByPriority,
  validateFinderInput,
} from "@/lib/dhikr-finder/client";
import { getNotice } from "@/lib/dhikr-finder/notices";
import { finderErrorResponseSchema } from "@/schemas/dhikr-finder";
import type {
  IFinderResponse,
  INotice,
  TFinderErrorCode,
} from "@/definitions";
import { describe, expect, it, vi } from "vitest";

// ───── FIXTURES ──────────────────────────────

const VALID_DHIKR = {
  id: "0f3e8b2c-5c1d-4e7a-9b60-2d4c6a8e1f03",
  dhikr: "اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ",
  translation: "O Allah, I seek refuge in You from anxiety and sorrow.",
  transliteration: "Allahumma inni a'udhu bika minal-hammi wal-hazan",
  bless: null,
  bless_en: null,
  repeat: 1,
  audio: null,
  narrator_ar: null,
  narrator_en: null,
  source_book_ar: null,
  source_book_en: null,
  hadith_number: null,
  grade_ar: null,
  grade_en: null,
  source_url: null,
  hisn_number: 120,
  categories_ar: ["أذكار الهم والحزن"],
  categories_en: ["Anxiety & Distress"],
};

const VALID_OK_RESPONSE: IFinderResponse = {
  status: "ok",
  mode: "grounded",
  fallback: false,
  fallbackReason: null,
  replyLanguage: "en",
  notices: [],
  suggestions: [
    {
      rank: 1,
      reason: "Directly addresses anxiety and sorrow.",
      dhikr: VALID_DHIKR,
    },
  ],
};

// ───── validateFinderInput ──────────────────────────────

describe("validateFinderInput", () => {
  it("normalizes control, zero-width, and repeated whitespace", () => {
    const result = validateFinderInput("  \u200Bhello\u0007   world\uFEFF  ");
    expect(result).toStrictEqual({
      ok: true,
      normalized: "hello world",
      codePointLength: 11,
    });
  });

  it("counts Unicode code points instead of UTF-16 code units", () => {
    const emojiPlusLetter = "a" + "🤲".repeat(299);
    expect(emojiPlusLetter.length).toBeGreaterThan(300);
    const result = validateFinderInput(emojiPlusLetter);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.codePointLength).toBe(300);
    }

    const tooLong = "a" + "🤲".repeat(300);
    expect(validateFinderInput(tooLong)).toStrictEqual({
      ok: false,
      reason: "too_long",
      codePointLength: 301,
    });
  });

  it("rejects short inputs and inputs with no Unicode letters", () => {
    expect(validateFinderInput("a")).toStrictEqual({
      ok: false,
      reason: "too_short",
      codePointLength: 1,
    });
    expect(validateFinderInput("12345 !!!")).toStrictEqual({
      ok: false,
      reason: "no_letter",
      codePointLength: 9,
    });
  });
});

// ───── NOTICES & SCRIPT DIRECTION ──────────────────────────────

describe("sortNoticesByPriority and resolveDisplayNotices", () => {
  it("sorts all 5 notice codes deterministically regardless of input order", () => {
    const shuffled: INotice[] = [
      getNotice("no_match", "en"),
      getNotice("keyword_fallback", "en"),
      getNotice("ruling_declined", "en"),
      getNotice("out_of_scope", "en"),
      getNotice("seek_support", "en"),
    ];

    expect(sortNoticesByPriority(shuffled).map((n) => n.code)).toStrictEqual([
      "seek_support",
      "out_of_scope",
      "ruling_declined",
      "keyword_fallback",
      "no_match",
    ]);
  });

  it("re-renders sorted notices in the active Display language via getNotice", () => {
    const serverNotices: INotice[] = [
      getNotice("ruling_declined", "en"),
      getNotice("seek_support", "en"),
    ];

    const resolvedAr = resolveDisplayNotices(serverNotices, "ar");
    expect(resolvedAr).toStrictEqual([
      getNotice("seek_support", "ar"),
      getNotice("ruling_declined", "ar"),
    ]);
  });
});

describe("getReasonDirection", () => {
  it("maps ar/egyptian to RTL with lang=ar, en to LTR with lang=en, franco to LTR without lang", () => {
    expect(getReasonDirection("ar")).toStrictEqual({ lang: "ar", dir: "rtl" });
    expect(getReasonDirection("egyptian")).toStrictEqual({
      lang: "ar",
      dir: "rtl",
    });
    expect(getReasonDirection("en")).toStrictEqual({ lang: "en", dir: "ltr" });
    expect(getReasonDirection("franco")).toStrictEqual({ dir: "ltr" });
  });
});

// ───── ERROR SCHEMAS & BUCKETS ──────────────────────────────

describe("finderErrorResponseSchema and mapFinderErrorBucket", () => {
  it("validates structured API errors and rejects extra keys", () => {
    expect(
      finderErrorResponseSchema.safeParse({
        error: { code: "rate_limited", message: "Too many requests" },
      }).success,
    ).toBe(true);

    expect(
      finderErrorResponseSchema.safeParse({
        error: { code: "unknown_code", message: "Oops" },
      }).success,
    ).toBe(false);
  });

  it("maps all 8 API error codes into plain-language recovery buckets", () => {
    const expected: Record<TFinderErrorCode, string> = {
      invalid_input: "invalid_input",
      payload_too_large: "payload_too_large",
      rate_limited: "rate_limited",
      service_unavailable: "service_unavailable",
      forbidden_origin: "retryable_error",
      method_not_allowed: "retryable_error",
      unsupported_media_type: "retryable_error",
      internal_error: "retryable_error",
    };

    for (const [code, bucket] of Object.entries(expected)) {
      expect(mapFinderErrorBucket(code as TFinderErrorCode)).toBe(bucket);
    }
  });
});

// ───── ARIA ANNOUNCEMENTS ──────────────────────────────

describe("buildFinderAnnouncement", () => {
  it("builds bilingual polite live-region announcements for every state", () => {
    expect(buildFinderAnnouncement({ kind: "loading" }, "en")).toBe(
      "Searching for matching adhkar...",
    );
    expect(
      buildFinderAnnouncement(
        { kind: "grounded", count: 1 },
        "en",
      ),
    ).toBe("Showing 1 suggested dhikr based on your situation.");
    expect(
      buildFinderAnnouncement(
        { kind: "grounded", count: 3 },
        "en",
      ),
    ).toBe("Showing 3 suggested adhkar based on your situation.");
    expect(
      buildFinderAnnouncement(
        { kind: "keyword_fallback", count: 2 },
        "en",
      ),
    ).toBe(
      "Smart matching is unavailable. Showing 2 verified keyword matches.",
    );
    expect(
      buildFinderAnnouncement(
        { kind: "no_match", fallback: true },
        "en",
      ),
    ).toContain("Smart matching is unavailable.");
    expect(
      buildFinderAnnouncement({ kind: "out_of_scope" }, "ar"),
    ).toContain("باحث");
    expect(
      buildFinderAnnouncement({ kind: "offline" }, "en"),
    ).toContain("offline");
    expect(
      buildFinderAnnouncement(
        { kind: "error", bucket: "rate_limited" },
        "en",
      ),
    ).toContain("wait a moment");
  });
});

// ───── requestDhikrFinder ──────────────────────────────

describe("requestDhikrFinder", () => {
  it("returns ok with validated IFinderResponse on HTTP 200", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(VALID_OK_RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const outcome = await requestDhikrFinder(
      { query: "feeling anxious", language: "en" },
      { fetchImpl },
    );

    expect(outcome).toStrictEqual({ ok: true, data: VALID_OK_RESPONSE });
    expect(fetchImpl).toHaveBeenCalledWith(
      "/api/dhikr-finder",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json" },
      }),
    );
  });

  it("rejects unknown notice codes on HTTP 200 as retryable_error", async () => {
    const badResponse = {
      ...VALID_OK_RESPONSE,
      notices: [{ code: "future_notice", text: "Surprise" }],
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(badResponse), { status: 200 }),
    );

    const outcome = await requestDhikrFinder(
      { query: "feeling anxious", language: "en" },
      { fetchImpl },
    );

    expect(outcome).toStrictEqual({
      ok: false,
      kind: "error",
      bucket: "retryable_error",
    });
  });

  it("maps valid non-200 error payloads and falls back on malformed error JSON", async () => {
    const rateLimitedFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: "rate_limited", message: "slow down" },
        }),
        { status: 429 },
      ),
    );
    expect(
      await requestDhikrFinder(
        { query: "feeling anxious", language: "en" },
        { fetchImpl: rateLimitedFetch },
      ),
    ).toStrictEqual({
      ok: false,
      kind: "error",
      bucket: "rate_limited",
    });

    const malformedFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("not-json", { status: 500 }),
    );
    expect(
      await requestDhikrFinder(
        { query: "feeling anxious", language: "en" },
        { fetchImpl: malformedFetch },
      ),
    ).toStrictEqual({
      ok: false,
      kind: "error",
      bucket: "retryable_error",
    });
  });

  it("returns offline on TypeError network failure and aborted on AbortError", async () => {
    const networkFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError("Failed to fetch"));
    expect(
      await requestDhikrFinder(
        { query: "feeling anxious", language: "en" },
        { fetchImpl: networkFetch },
      ),
    ).toStrictEqual({ ok: false, kind: "offline" });

    const controller = new AbortController();
    controller.abort();
    const abortFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException("Aborted", "AbortError"));
    expect(
      await requestDhikrFinder(
        { query: "feeling anxious", language: "en" },
        { signal: controller.signal, fetchImpl: abortFetch },
      ),
    ).toStrictEqual({ ok: false, kind: "aborted" });
  });
});
