// ───── MODEL & LIMIT CONSTANTS ──────────────────────────────

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 768;
export const DOCUMENT_EMBEDDING_TASK_TYPE = "RETRIEVAL_DOCUMENT";
export const QUERY_EMBEDDING_TASK_TYPE = "RETRIEVAL_QUERY";

export const GENERATION_MODEL = "gemini-3.1-flash-lite";
export const GENERATION_THINKING_LEVEL = "low" as const;

export const MAX_BODY_BYTES = 4096;
export const MIN_QUERY_CODE_POINTS = 2;
export const MAX_QUERY_CODE_POINTS = 300;
export const CANDIDATE_WINDOW_LIMIT = 10;
export const MAX_SUGGESTIONS = 5;
export const MAX_PROPOSAL_PICKS = 20;
export const MAX_REASON_LENGTH = 240;

export const EMBED_TIMEOUT_MS = 5000;
export const MAX_GENERATE_TIMEOUT_MS = 12000;
export const DB_RESERVE_MS = 1500;
export const REQUEST_DEADLINE_MS = 15000;

// Shared across runtime pipeline and CLI env checks so both accept classic AIza and AQ. keys.
export const GOOGLE_API_KEY_REGEX =
  /^(?:AIza[0-9A-Za-z_-]{35}|AQ\.[0-9A-Za-z_-]{50})$/;
