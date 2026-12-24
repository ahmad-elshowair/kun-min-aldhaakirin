import type { ISearchAdhkarResult } from "./adhkar";

// ───── REQUEST & LANGUAGE TYPES ──────────────────────────────

export type TFinderLanguage = "ar" | "en";

export type TReplyLanguage = "ar" | "en" | "egyptian" | "franco";

export interface IFinderRequest {
  query: string;
  language: TFinderLanguage;
}

// ───── RESPONSE & SUGGESTION TYPES ──────────────────────────────

export type TFinderStatus = "ok" | "no_match" | "out_of_scope";

export type TFinderMode = "grounded" | "keyword_fallback";

export type TFallbackReason =
  | "rate_limited"
  | "provider_error"
  | "timeout"
  | "invalid_output"
  | "not_configured";

export type TOutOfScopeCategory =
  | "religious_ruling"
  | "off_topic"
  | "instruction_override";

export type TNoticeCode =
  | "no_match"
  | "out_of_scope"
  | "ruling_declined"
  | "seek_support"
  | "keyword_fallback";

export interface INotice {
  code: TNoticeCode;
  text: string;
}

export type ISuggestionDhikr = Omit<
  ISearchAdhkarResult,
  "rrf_score" | "semantic_similarity"
>;

export interface ISuggestion {
  rank: number;
  reason: string | null;
  dhikr: ISuggestionDhikr;
}

export interface IFinderResponse {
  status: TFinderStatus;
  mode: TFinderMode;
  fallback: boolean;
  fallbackReason: TFallbackReason | null;
  replyLanguage: TReplyLanguage;
  notices: INotice[];
  suggestions: ISuggestion[];
}

// ───── AI PROPOSAL TYPES ──────────────────────────────

export interface IAiProposalPick {
  id: string;
  reason: string;
}

export interface IAiProposal {
  scope: "in_scope" | "out_of_scope";
  outOfScopeCategory: TOutOfScopeCategory | null;
  rulingDeclined: boolean;
  distress: boolean;
  replyLanguage: TReplyLanguage;
  picks: IAiProposalPick[];
}

// ───── ERROR & LOG TYPES ──────────────────────────────

export type TFinderErrorCode =
  | "invalid_input"
  | "payload_too_large"
  | "unsupported_media_type"
  | "method_not_allowed"
  | "forbidden_origin"
  | "rate_limited"
  | "service_unavailable"
  | "internal_error";

export interface IFinderErrorResponse {
  error: {
    code: TFinderErrorCode;
    message: string;
  };
}

export interface IFinderLogEvent {
  event: "dhikr_finder_request";
  httpStatus: number;
  status?: TFinderStatus;
  mode?: TFinderMode;
  fallbackReason?: TFallbackReason | null;
  outOfScopeCategory?: TOutOfScopeCategory | null;
  candidateCount?: number;
  suggestionCount?: number;
  droppedIdCount?: number;
  droppedReasonCount?: number;
  embedMs?: number;
  hybridDbMs?: number;
  generateMs?: number;
  fallbackDbMs?: number;
  totalMs: number;
}
