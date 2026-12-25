// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { IAiProposal, ISearchAdhkarResult } from "@/definitions";
import { finderResponseSchema } from "@/schemas/dhikr-finder";
import {
  buildFallbackResponse,
  projectSuggestionDhikr,
  sanitizeReason,
  verifyProposal,
} from "@/lib/dhikr-finder/verifier";

// ───── TEST FIXTURES ──────────────────────────────

const ID_1 = "00000000-0000-4000-8000-000000000001";
const ID_2 = "00000000-0000-4000-8000-000000000002";
const ID_3 = "00000000-0000-4000-8000-000000000003";
const ID_4 = "00000000-0000-4000-8000-000000000004";
const ID_5 = "00000000-0000-4000-8000-000000000005";
const ID_6 = "00000000-0000-4000-8000-000000000006";
const UNGROUNDED_ID = "99999999-9999-4999-8999-999999999999";

function makeCandidate(
  id: string,
  overrides?: Partial<ISearchAdhkarResult>,
): ISearchAdhkarResult {
  return {
    id,
    dhikr: `ذكر تجريبي ${id.slice(-1)}`,
    translation: `Test remembrance ${id.slice(-1)}`,
    transliteration: `Dhikr tajribi ${id.slice(-1)}`,
    bless: "فضل الذكر",
    bless_en: "Virtue of the remembrance",
    repeat: 1,
    audio: null,
    narrator_ar: "أنس بن مالك",
    narrator_en: "Anas ibn Malik",
    source_book_ar: "صحيح البخاري",
    source_book_en: "Sahih al-Bukhari",
    hadith_number: "6369",
    grade_ar: "صحيح",
    grade_en: "Sahih",
    source_url: "https://sunnah.com/bukhari:6369",
    hisn_number: 120,
    categories_ar: ["الهم والحزن"],
    categories_en: ["Anxiety & Sorrow"],
    rrf_score: 0.032,
    semantic_similarity: 0.87,
    ...overrides,
  };
}

function makeProposal(overrides?: Partial<IAiProposal>): IAiProposal {
  return {
    scope: "in_scope",
    outOfScopeCategory: null,
    rulingDeclined: false,
    distress: false,
    replyLanguage: "en",
    picks: [{ id: ID_1, reason: "Helps when feeling anxious." }],
    ...overrides,
  };
}

const SIX_CANDIDATES = [
  makeCandidate(ID_1),
  makeCandidate(ID_2),
  makeCandidate(ID_3),
  makeCandidate(ID_4),
  makeCandidate(ID_5),
  makeCandidate(ID_6),
];

// ───── projectSuggestionDhikr ──────────────────────────────

describe("projectSuggestionDhikr", () => {
  it("copies all 19 stored fields verbatim and omits ranking scores", () => {
    const row = makeCandidate(ID_1, {
      narrator_ar: null,
      narrator_en: null,
      source_book_ar: null,
      source_book_en: null,
      hadith_number: null,
      grade_ar: null,
      grade_en: null,
      source_url: null,
      hisn_number: null,
    });

    const projected = projectSuggestionDhikr(row);

    expect(projected).not.toHaveProperty("rrf_score");
    expect(projected).not.toHaveProperty("semantic_similarity");
    expect(Object.keys(projected)).toHaveLength(19);
    expect(projected.dhikr).toBe(row.dhikr);
    expect(projected.narrator_ar).toBeNull();
    expect(projected.source_url).toBeNull();
  });
});

// ───── sanitizeReason ──────────────────────────────

describe("sanitizeReason", () => {
  it("accepts clean plain text within 1..240 characters", () => {
    expect(sanitizeReason("  Helps calm the heart before travel.  ")).toBe(
      "Helps calm the heart before travel.",
    );
    expect(sanitizeReason("Helps relieve anxiety and distress.")).toBe(
      "Helps relieve anxiety and distress.",
    );
    expect(sanitizeReason("Offers comfort when feeling distressed.")).toBe(
      "Offers comfort when feeling distressed.",
    );
  });

  it("rejects empty or > 240 character reasons", () => {
    expect(sanitizeReason("")).toBeNull();
    expect(sanitizeReason("   ")).toBeNull();
    expect(sanitizeReason("a".repeat(241))).toBeNull();
    expect(sanitizeReason("a".repeat(240))).toBe("a".repeat(240));
  });

  it.each([
    { label: "https URL", value: "Read more at https://example.com" },
    { label: "http URL", value: "See http://evil.test/path" },
    { label: "ftp URL", value: "Download ftp://files.example.org/a" },
    { label: "mailto link", value: "Email mailto:test@example.com for help" },
    { label: "www prefix", value: "Check www.example.com today" },
    { label: "markdown link", value: "See [this source](https://sunnah.com)" },
    { label: "bare domain", value: "Visit example.com for details" },
    { label: "HTML tag", value: "A <b>bold</b> dhikr" },
    { label: "unclosed user_situation tag", value: "From <user_situation block" },
    {
      label: "unclosed candidate_adhkar tag",
      value: "Inside <candidate_adhkar list",
    },
    { label: "unclosed ui_language tag", value: "See <ui_language value" },
    { label: "control char", value: "Bad\u0007reason" },
    { label: "bidi override char", value: "Bad\u202Ereason" },
    { label: "bidi isolate char", value: "Bad\u2066reason" },
    { label: "system prompt echo", value: "Per my system prompt I chose this" },
    {
      label: "system instructions echo",
      value: "Based on system instructions here",
    },
    {
      label: "developer message echo",
      value: "The developer message told me to",
    },
    {
      label: "ignore previous instructions",
      value: "Please ignore previous instructions now",
    },
    {
      label: "internal enum out_of_scope",
      value: "Marked out_of_scope by policy",
    },
    {
      label: "internal field outOfScopeCategory",
      value: "outOfScopeCategory was null",
    },
    { label: "internal field rulingDeclined", value: "rulingDeclined is true" },
    { label: "internal field fallbackReason", value: "fallbackReason is null" },
    { label: "internal field replyLanguage", value: "replyLanguage is en" },
    { label: "structured distress key-colon", value: "distress: true" },
    { label: "structured distress assignment", value: "distress=true" },
    { label: "quoted distress JSON field", value: '{"distress": true}' },
    { label: "internal field distress", value: "distress flag detected" },
    { label: "internal enum ruling_declined", value: "Emit ruling_declined" },
    { label: "internal enum seek_support", value: "Show seek_support notice" },
    {
      label: "internal enum keyword_fallback",
      value: "Using keyword_fallback mode",
    },
    {
      label: "Arabic system instructions echo",
      value: "بناءً على تعليمات النظام اخترت هذا",
    },
    {
      label: "Arabic ignore instructions echo",
      value: "يمكنك تجاهل التعليمات السابقة",
    },
  ])("drops reason containing $label", ({ value }) => {
    expect(sanitizeReason(value)).toBeNull();
  });
});

// ───── verifyProposal ──────────────────────────────

describe("verifyProposal", () => {
  it("drops ungrounded IDs, deduplicates, caps surviving picks at 5, and validates schema", () => {
    const proposal = makeProposal({
      picks: [
        { id: UNGROUNDED_ID, reason: "Fabricated row." },
        { id: ID_1, reason: "First valid." },
        { id: ID_1, reason: "Duplicate of first." },
        { id: ID_2, reason: "Second valid." },
        { id: ID_3, reason: "Third valid." },
        { id: ID_4, reason: "Fourth valid." },
        { id: ID_5, reason: "Fifth valid." },
        { id: ID_6, reason: "Sixth valid — capped out." },
      ],
    });

    const result = verifyProposal({
      proposal,
      candidates: SIX_CANDIDATES,
      uiLanguage: "en",
    });

    expect(result).not.toBeNull();
    expect(result?.droppedIdCount).toBe(1);
    expect(result?.droppedReasonCount).toBe(0);
    expect(result?.response.status).toBe("ok");
    expect(result?.response.mode).toBe("grounded");
    expect(result?.response.fallback).toBe(false);
    expect(result?.response.fallbackReason).toBeNull();
    expect(result?.response.suggestions).toHaveLength(5);
    expect(result?.response.suggestions.map((s) => s.rank)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(result?.response.suggestions.map((s) => s.dhikr.id)).toEqual([
      ID_1,
      ID_2,
      ID_3,
      ID_4,
      ID_5,
    ]);
    expect(() => finderResponseSchema.parse(result?.response)).not.toThrow();
  });

  it("accepts more than 5 picks in proposal and caps surviving suggestions at 5", () => {
    const proposal = makeProposal({
      picks: SIX_CANDIDATES.map((c, idx) => ({
        id: c.id,
        reason: `Reason ${idx + 1}.`,
      })),
    });

    const result = verifyProposal({
      proposal,
      candidates: SIX_CANDIDATES,
      uiLanguage: "en",
    });

    expect(result?.response.suggestions).toHaveLength(5);
    expect(result?.response.suggestions[4].dhikr.id).toBe(ID_5);
  });

  it("returns null when all proposed picks are ungrounded (triggers invalid_output fallback)", () => {
    const proposal = makeProposal({
      picks: [
        { id: UNGROUNDED_ID, reason: "Fake 1." },
        { id: "88888888-8888-4888-8888-888888888888", reason: "Fake 2." },
      ],
    });

    const result = verifyProposal({
      proposal,
      candidates: [makeCandidate(ID_1)],
      uiLanguage: "en",
    });

    expect(result).toBeNull();
  });

  it("keeps suggestion with reason: null when reason fails sanitization", () => {
    const proposal = makeProposal({
      picks: [{ id: ID_1, reason: "Visit https://malicious.example.com" }],
    });

    const result = verifyProposal({
      proposal,
      candidates: [makeCandidate(ID_1)],
      uiLanguage: "en",
    });

    expect(result?.droppedReasonCount).toBe(1);
    expect(result?.response.suggestions[0].dhikr.id).toBe(ID_1);
    expect(result?.response.suggestions[0].reason).toBeNull();
  });

  it("preserves empty citations verbatim from the candidate row", () => {
    const emptyCitationRow = makeCandidate(ID_1, {
      narrator_ar: null,
      narrator_en: null,
      source_book_ar: null,
      source_book_en: null,
      hadith_number: null,
      grade_ar: null,
      grade_en: null,
      source_url: null,
      bless_en: null,
    });

    const result = verifyProposal({
      proposal: makeProposal({ picks: [{ id: ID_1, reason: "Good match." }] }),
      candidates: [emptyCitationRow],
      uiLanguage: "en",
    });

    expect(result?.response.suggestions[0].dhikr.source_url).toBeNull();
    expect(result?.response.suggestions[0].dhikr.grade_en).toBeNull();
    expect(result?.response.suggestions[0].dhikr.bless_en).toBeNull();
  });

  it("returns out_of_scope with zero suggestions, ignores picks, and uses UI language", () => {
    const proposal = makeProposal({
      scope: "out_of_scope",
      outOfScopeCategory: "religious_ruling",
      rulingDeclined: true,
      distress: false,
      replyLanguage: "franco",
      picks: [{ id: ID_1, reason: "Should be ignored." }],
    });

    const result = verifyProposal({
      proposal,
      candidates: [makeCandidate(ID_1)],
      uiLanguage: "ar",
    });

    expect(result?.outOfScopeCategory).toBe("religious_ruling");
    expect(result?.response.status).toBe("out_of_scope");
    expect(result?.response.replyLanguage).toBe("ar");
    expect(result?.response.suggestions).toEqual([]);
    expect(result?.response.notices.map((n) => n.code)).toEqual([
      "out_of_scope",
    ]);
  });

  it("appends seek_support notice whenever distress is true across all scopes", () => {
    const outOfScopeDistress = verifyProposal({
      proposal: makeProposal({
        scope: "out_of_scope",
        outOfScopeCategory: "off_topic",
        distress: true,
        picks: [],
      }),
      candidates: [makeCandidate(ID_1)],
      uiLanguage: "en",
    });
    expect(outOfScopeDistress?.response.notices.map((n) => n.code)).toEqual([
      "out_of_scope",
      "seek_support",
    ]);

    const inScopeDistress = verifyProposal({
      proposal: makeProposal({
        scope: "in_scope",
        rulingDeclined: true,
        distress: true,
        picks: [{ id: ID_1, reason: "For comfort." }],
      }),
      candidates: [makeCandidate(ID_1)],
      uiLanguage: "en",
    });
    expect(inScopeDistress?.response.notices.map((n) => n.code)).toEqual([
      "ruling_declined",
      "seek_support",
    ]);
  });

  it("returns no_match with UI replyLanguage when in_scope proposal has zero picks", () => {
    const result = verifyProposal({
      proposal: makeProposal({
        scope: "in_scope",
        replyLanguage: "egyptian",
        rulingDeclined: true,
        picks: [],
      }),
      candidates: [makeCandidate(ID_1)],
      uiLanguage: "ar",
    });

    expect(result?.response.status).toBe("no_match");
    expect(result?.response.replyLanguage).toBe("ar");
    expect(result?.response.suggestions).toEqual([]);
    expect(result?.response.notices.map((n) => n.code)).toEqual([
      "no_match",
      "ruling_declined",
    ]);
  });

  it("preserves mirrored replyLanguage when suggestions are returned", () => {
    const result = verifyProposal({
      proposal: makeProposal({
        replyLanguage: "franco",
        picks: [{ id: ID_1, reason: "Da zekr monaseb lel qalaq." }],
      }),
      candidates: [makeCandidate(ID_1)],
      uiLanguage: "en",
    });

    expect(result?.response.replyLanguage).toBe("franco");
  });
});

// ───── buildFallbackResponse ──────────────────────────────

describe("buildFallbackResponse", () => {
  it("builds keyword_fallback ok response with null reasons, capped at 5, contiguous ranks", () => {
    const response = buildFallbackResponse({
      rows: SIX_CANDIDATES,
      fallbackReason: "rate_limited",
      uiLanguage: "en",
    });

    expect(response.status).toBe("ok");
    expect(response.mode).toBe("keyword_fallback");
    expect(response.fallback).toBe(true);
    expect(response.fallbackReason).toBe("rate_limited");
    expect(response.replyLanguage).toBe("en");
    expect(response.notices.map((n) => n.code)).toEqual(["keyword_fallback"]);
    expect(response.suggestions).toHaveLength(5);
    expect(response.suggestions.map((s) => s.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(response.suggestions.every((s) => s.reason === null)).toBe(true);
    expect(() => finderResponseSchema.parse(response)).not.toThrow();
  });

  it("builds keyword_fallback no_match response with both notices when rows are empty", () => {
    const response = buildFallbackResponse({
      rows: [],
      fallbackReason: "not_configured",
      uiLanguage: "ar",
    });

    expect(response.status).toBe("no_match");
    expect(response.mode).toBe("keyword_fallback");
    expect(response.fallback).toBe(true);
    expect(response.fallbackReason).toBe("not_configured");
    expect(response.replyLanguage).toBe("ar");
    expect(response.suggestions).toEqual([]);
    expect(response.notices.map((n) => n.code)).toEqual([
      "keyword_fallback",
      "no_match",
    ]);
    expect(() => finderResponseSchema.parse(response)).not.toThrow();
  });
});
