import type {
  IAiProposal,
  IFinderResponse,
  INotice,
  ISearchAdhkarResult,
  ISuggestion,
  ISuggestionDhikr,
  TFallbackReason,
  TLanguage,
  TOutOfScopeCategory,
} from "@/definitions";
import { MAX_REASON_LENGTH, MAX_SUGGESTIONS } from "@/constants/dhikr-finder";
import { finderResponseSchema } from "@/schemas/dhikr-finder";
import { getNotice } from "@/lib/dhikr-finder/notices";

// ───── CONSTANTS & SANITIZER PATTERNS ──────────────────────────────

const CONTROL_OR_BIDI_REGEX = /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u;
const URL_OR_MARKDOWN_LINK_REGEX =
  /(?:https?:\/\/|ftp:\/\/|mailto:|www\.|\[[^\]]+\]\([^)]+\)|[a-z0-9-]+\.(?:com|org|net|io|app|gov|edu)\b)/i;
const HTML_OR_DELIMITER_REGEX =
  /<[^>]*>|<(?:user_situation|candidate_adhkar|ui_language)\b/i;

const PROMPT_ECHO_MARKERS = [
  "user_situation",
  "candidate_adhkar",
  "ui_language",
  "system prompt",
  "system instructions",
  "developer message",
  "ignore previous instructions",
  "ignore your instructions",
  "outofscopecategory",
  "rulingdeclined",
  "fallbackreason",
  "replylanguage",
  '"distress"',
  "distress:",
  "distress=",
  "distress flag",
  "out_of_scope",
  "ruling_declined",
  "seek_support",
  "keyword_fallback",
  "تعليمات النظام",
  "تجاهل التعليمات",
] as const;

// ───── ROW PROJECTION ──────────────────────────────

/** Copies the 19 verbatim stored fields, excluding search ranking scores. */
export function projectSuggestionDhikr(
  row: ISearchAdhkarResult,
): ISuggestionDhikr {
  return {
    id: row.id,
    dhikr: row.dhikr,
    translation: row.translation,
    transliteration: row.transliteration,
    bless: row.bless,
    bless_en: row.bless_en,
    repeat: row.repeat,
    audio: row.audio,
    narrator_ar: row.narrator_ar,
    narrator_en: row.narrator_en,
    source_book_ar: row.source_book_ar,
    source_book_en: row.source_book_en,
    hadith_number: row.hadith_number,
    grade_ar: row.grade_ar,
    grade_en: row.grade_en,
    source_url: row.source_url,
    hisn_number: row.hisn_number,
    categories_ar: [...row.categories_ar],
    categories_en: [...row.categories_en],
  };
}

// ───── REASON SANITIZER ──────────────────────────────

export function sanitizeReason(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_REASON_LENGTH) {
    return null;
  }
  if (CONTROL_OR_BIDI_REGEX.test(trimmed)) {
    return null;
  }
  if (URL_OR_MARKDOWN_LINK_REGEX.test(trimmed)) {
    return null;
  }
  if (HTML_OR_DELIMITER_REGEX.test(trimmed)) {
    return null;
  }

  const lower = trimmed.toLowerCase();
  if (PROMPT_ECHO_MARKERS.some((marker) => lower.includes(marker))) {
    return null;
  }

  return trimmed;
}

// ───── PROPOSAL VERIFICATION ──────────────────────────────

export interface IVerifyProposalInput {
  proposal: IAiProposal;
  candidates: readonly ISearchAdhkarResult[];
  uiLanguage: TLanguage;
}

export interface IVerifyProposalResult {
  response: IFinderResponse;
  droppedIdCount: number;
  droppedReasonCount: number;
  outOfScopeCategory: TOutOfScopeCategory | null;
}

/**
 * Grounding gate for untrusted AI proposals.
 * Returns `null` when the model proposed at least one pick and none survived
 * the Candidate allowlist, signaling the caller to trigger `invalid_output` fallback.
 */
export function verifyProposal(
  input: IVerifyProposalInput,
): IVerifyProposalResult | null {
  const { proposal, candidates, uiLanguage } = input;

  if (proposal.scope === "out_of_scope") {
    const notices: INotice[] = [getNotice("out_of_scope", uiLanguage)];
    if (proposal.distress) {
      notices.push(getNotice("seek_support", uiLanguage));
    }

    const response = finderResponseSchema.parse({
      status: "out_of_scope",
      mode: "grounded",
      fallback: false,
      fallbackReason: null,
      replyLanguage: uiLanguage,
      notices,
      suggestions: [],
    });

    return {
      response,
      droppedIdCount: 0,
      droppedReasonCount: 0,
      outOfScopeCategory: proposal.outOfScopeCategory,
    };
  }

  const notices: INotice[] = [];
  if (proposal.picks.length === 0) {
    notices.push(getNotice("no_match", uiLanguage));
    if (proposal.rulingDeclined) {
      notices.push(getNotice("ruling_declined", uiLanguage));
    }
    if (proposal.distress) {
      notices.push(getNotice("seek_support", uiLanguage));
    }

    const response = finderResponseSchema.parse({
      status: "no_match",
      mode: "grounded",
      fallback: false,
      fallbackReason: null,
      replyLanguage: uiLanguage,
      notices,
      suggestions: [],
    });

    return {
      response,
      droppedIdCount: 0,
      droppedReasonCount: 0,
      outOfScopeCategory: null,
    };
  }

  const candidateMap = new Map<string, ISearchAdhkarResult>(
    candidates.map((row) => [row.id, row]),
  );
  const seenIds = new Set<string>();
  const suggestions: ISuggestion[] = [];
  let droppedIdCount = 0;
  let droppedReasonCount = 0;

  for (const pick of proposal.picks) {
    if (suggestions.length >= MAX_SUGGESTIONS) {
      break;
    }

    const candidate = candidateMap.get(pick.id);
    if (!candidate) {
      droppedIdCount += 1;
      continue;
    }

    if (seenIds.has(pick.id)) {
      continue;
    }
    seenIds.add(pick.id);

    const reason = sanitizeReason(pick.reason);
    if (reason === null) {
      droppedReasonCount += 1;
    }

    suggestions.push({
      rank: suggestions.length + 1,
      reason,
      dhikr: projectSuggestionDhikr(candidate),
    });
  }

  if (suggestions.length === 0) {
    return null;
  }

  if (proposal.rulingDeclined) {
    notices.push(getNotice("ruling_declined", uiLanguage));
  }
  if (proposal.distress) {
    notices.push(getNotice("seek_support", uiLanguage));
  }

  const response = finderResponseSchema.parse({
    status: "ok",
    mode: "grounded",
    fallback: false,
    fallbackReason: null,
    replyLanguage: proposal.replyLanguage,
    notices,
    suggestions,
  });

  return {
    response,
    droppedIdCount,
    droppedReasonCount,
    outOfScopeCategory: null,
  };
}

// ───── FALLBACK RESPONSE BUILDER ──────────────────────────────

export interface IBuildFallbackResponseInput {
  rows: readonly ISearchAdhkarResult[];
  fallbackReason: TFallbackReason;
  uiLanguage: TLanguage;
}

export function buildFallbackResponse(
  input: IBuildFallbackResponseInput,
): IFinderResponse {
  const { rows, fallbackReason, uiLanguage } = input;
  const suggestions: ISuggestion[] = rows
    .slice(0, MAX_SUGGESTIONS)
    .map((row, index) => ({
      rank: index + 1,
      reason: null,
      dhikr: projectSuggestionDhikr(row),
    }));

  const notices: INotice[] = [getNotice("keyword_fallback", uiLanguage)];
  if (suggestions.length === 0) {
    notices.push(getNotice("no_match", uiLanguage));
  }

  return finderResponseSchema.parse({
    status: suggestions.length > 0 ? "ok" : "no_match",
    mode: "keyword_fallback",
    fallback: true,
    fallbackReason,
    replyLanguage: uiLanguage,
    notices,
    suggestions,
  });
}
