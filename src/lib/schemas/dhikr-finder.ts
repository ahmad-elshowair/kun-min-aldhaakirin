import { z } from "zod";
import type {
  IAiProposal,
  IFinderRequest,
  IFinderResponse,
  INotice,
  ISuggestion,
  ISuggestionDhikr,
  TFallbackReason,
  TFinderLanguage,
  TFinderMode,
  TFinderStatus,
  TNoticeCode,
  TOutOfScopeCategory,
  TReplyLanguage,
} from "../../definitions/dhikr-finder";
import { searchAdhkarResultRowSchema } from "./adhkar";

// ───── MODEL & LIMIT CONSTANTS ──────────────────────────────

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 768;
export const DOCUMENT_EMBEDDING_TASK_TYPE = "RETRIEVAL_DOCUMENT";
export const QUERY_EMBEDDING_TASK_TYPE = "RETRIEVAL_QUERY";

export const GENERATION_MODEL = "gemini-3.8-flash";
export const GENERATION_THINKING_LEVEL = "low" as const;

export const MAX_BODY_BYTES = 4096;
export const MIN_QUERY_CODE_POINTS = 2;
export const MAX_QUERY_CODE_POINTS = 300;
export const CANDIDATE_WINDOW_LIMIT = 10;
export const MAX_SUGGESTIONS = 5;
export const MAX_PROPOSAL_PICKS = 20;
export const MAX_REASON_LENGTH = 240;

export const EMBED_TIMEOUT_MS = 5000;
export const MAX_GENERATE_TIMEOUT_MS = 10000;
export const DB_RESERVE_MS = 1500;
export const REQUEST_DEADLINE_MS = 15000;

// Shared across runtime pipeline and CLI env checks so both accept classic AIza and AQ. keys.
export const GOOGLE_API_KEY_REGEX =
  /^(?:AIza[0-9A-Za-z_-]{35}|AQ\.[0-9A-Za-z_-]{50})$/;

// ───── QUERY NORMALIZATION ──────────────────────────────

const ZERO_WIDTH_OR_BIDI_REGEX =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const CONTROL_CHARS_REGEX = /\p{Cc}/gu;
const UNICODE_LETTER_REGEX = /\p{L}/u;

export function normalizeFinderQuery(raw: string): string {
  return raw
    .replace(CONTROL_CHARS_REGEX, "")
    .replace(ZERO_WIDTH_OR_BIDI_REGEX, "")
    .replace(/\s+/g, " ")
    .trim();
}

// ───── EMBEDDING VALIDATION & NORMALIZATION ──────────────────────────────

const NORM_TOLERANCE = 1e-6;

/** Verifies 768 finite numbers with a positive finite L2 norm and unit-normalizes when needed. */
export function validateAndNormalizeEmbedding(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length !== EMBEDDING_DIMENSIONS) {
    return null;
  }

  for (let i = 0; i < raw.length; i += 1) {
    const value: unknown = raw[i];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return null;
    }
  }

  const vector = raw as number[];
  // Math.hypot avoids overflow on large finite components.
  const norm = Math.hypot(...vector);
  if (!(norm > 0) || !Number.isFinite(norm)) {
    return null;
  }

  if (Math.abs(norm - 1) <= NORM_TOLERANCE) {
    return vector;
  }

  return vector.map((value) => value / norm);
}

// ───── ENUM SCHEMAS ──────────────────────────────

export const finderLanguageSchema = z.enum([
  "ar",
  "en",
]) satisfies z.ZodType<TFinderLanguage>;

export const replyLanguageSchema = z.enum([
  "ar",
  "en",
  "egyptian",
  "franco",
]) satisfies z.ZodType<TReplyLanguage>;

export const finderStatusSchema = z.enum([
  "ok",
  "no_match",
  "out_of_scope",
]) satisfies z.ZodType<TFinderStatus>;

export const finderModeSchema = z.enum([
  "grounded",
  "keyword_fallback",
]) satisfies z.ZodType<TFinderMode>;

export const fallbackReasonSchema = z.enum([
  "rate_limited",
  "provider_error",
  "timeout",
  "invalid_output",
  "not_configured",
]) satisfies z.ZodType<TFallbackReason>;

export const outOfScopeCategorySchema = z.enum([
  "religious_ruling",
  "off_topic",
  "instruction_override",
]) satisfies z.ZodType<TOutOfScopeCategory>;

export const noticeCodeSchema = z.enum([
  "no_match",
  "out_of_scope",
  "ruling_declined",
  "seek_support",
  "keyword_fallback",
]) satisfies z.ZodType<TNoticeCode>;

// ───── REQUEST SCHEMA ──────────────────────────────

export const finderRequestSchema = z
  .object({
    query: z
      .string()
      .transform(normalizeFinderQuery)
      .superRefine((normalized, ctx) => {
        const codePointLength = Array.from(normalized).length;
        if (
          codePointLength < MIN_QUERY_CODE_POINTS ||
          codePointLength > MAX_QUERY_CODE_POINTS
        ) {
          ctx.addIssue({
            code: "custom",
            message: `Query length must be between ${MIN_QUERY_CODE_POINTS} and ${MAX_QUERY_CODE_POINTS} characters`,
          });
          return;
        }
        if (!UNICODE_LETTER_REGEX.test(normalized)) {
          ctx.addIssue({
            code: "custom",
            message: "Query must contain at least one letter",
          });
        }
      }),
    language: finderLanguageSchema,
  })
  .strict() satisfies z.ZodType<IFinderRequest>;

// ───── AI PROPOSAL SCHEMA ──────────────────────────────

export const aiProposalPickSchema = z
  .object({
    id: z.string().min(1),
    reason: z.string(),
  })
  .strict();

export const aiProposalSchema = z
  .object({
    scope: z.enum(["in_scope", "out_of_scope"]),
    outOfScopeCategory: outOfScopeCategorySchema.nullable(),
    rulingDeclined: z.boolean(),
    distress: z.boolean(),
    replyLanguage: replyLanguageSchema,
    // Capped at 20 to bound untrusted payload size; verifyProposal trims surviving picks to 5.
    picks: z.array(aiProposalPickSchema).max(MAX_PROPOSAL_PICKS),
  })
  .strict()
  .superRefine((proposal, ctx) => {
    if (proposal.scope === "in_scope" && proposal.outOfScopeCategory !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["outOfScopeCategory"],
        message: "outOfScopeCategory must be null when scope is in_scope",
      });
    }
    if (
      proposal.scope === "out_of_scope" &&
      proposal.outOfScopeCategory === null
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["outOfScopeCategory"],
        message:
          "outOfScopeCategory must be non-null when scope is out_of_scope",
      });
    }
  }) satisfies z.ZodType<IAiProposal>;

// ───── RESPONSE SCHEMAS ──────────────────────────────

export const suggestionDhikrSchema = searchAdhkarResultRowSchema.omit({
  rrf_score: true,
  semantic_similarity: true,
}) satisfies z.ZodType<ISuggestionDhikr>;

export const noticeSchema = z
  .object({
    code: noticeCodeSchema,
    text: z.string().min(1),
  })
  .strict() satisfies z.ZodType<INotice>;

export const suggestionSchema = z
  .object({
    rank: z.number().int().min(1).max(MAX_SUGGESTIONS),
    reason: z.string().min(1).max(MAX_REASON_LENGTH).nullable(),
    dhikr: suggestionDhikrSchema,
  })
  .strict() satisfies z.ZodType<ISuggestion>;

export const finderResponseSchema = z
  .object({
    status: finderStatusSchema,
    mode: finderModeSchema,
    fallback: z.boolean(),
    fallbackReason: fallbackReasonSchema.nullable(),
    replyLanguage: replyLanguageSchema,
    notices: z.array(noticeSchema),
    suggestions: z.array(suggestionSchema).max(MAX_SUGGESTIONS),
  })
  .strict()
  .superRefine((response, ctx) => {
    const isFallback = response.mode === "keyword_fallback";
    if (response.fallback !== isFallback) {
      ctx.addIssue({
        code: "custom",
        path: ["fallback"],
        message: "fallback must match mode === 'keyword_fallback'",
      });
    }
    if (isFallback && response.fallbackReason === null) {
      ctx.addIssue({
        code: "custom",
        path: ["fallbackReason"],
        message: "fallbackReason must be set in keyword_fallback mode",
      });
    }
    if (!isFallback && response.fallbackReason !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["fallbackReason"],
        message: "fallbackReason must be null in grounded mode",
      });
    }
    if (response.status === "ok" && response.suggestions.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["suggestions"],
        message: "ok responses must include at least one suggestion",
      });
    }
    if (response.status !== "ok" && response.suggestions.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["suggestions"],
        message: "non-ok responses must not include suggestions",
      });
    }
    for (let i = 0; i < response.suggestions.length; i += 1) {
      if (response.suggestions[i].rank !== i + 1) {
        ctx.addIssue({
          code: "custom",
          path: ["suggestions", i, "rank"],
          message: "suggestion ranks must be contiguous starting at 1",
        });
      }
      if (isFallback && response.suggestions[i].reason !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["suggestions", i, "reason"],
          message: "keyword_fallback suggestions must have null reason",
        });
      }
    }
  }) satisfies z.ZodType<IFinderResponse>;
