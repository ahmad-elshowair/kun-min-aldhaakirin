import { APICallError } from "ai";
import { z } from "zod";
import {
  DOCUMENT_EMBEDDING_TASK_TYPE,
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  QUERY_EMBEDDING_TASK_TYPE,
} from "../../src/lib/schemas/dhikr-finder";
import { compareCategoryNames, type ISearchTextCategory } from "./corpus";

// ───── CONSTANTS ──────────────────────────────

export {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  QUERY_EMBEDDING_TASK_TYPE,
};
export const EMBEDDING_TASK_TYPE = DOCUMENT_EMBEDDING_TASK_TYPE;
export const MIN_BATCH_SIZE = 10;
export const DEFAULT_BATCH_SIZE = 12;
export const MAX_BATCH_SIZE = 15;
export const DEFAULT_DELAY_MS = 1500;
// Pre-flight char guard before Gemini's 2,048-token cap avoids paying for non-retryable failures.
export const MAX_INPUT_CHARS = 6000;
export const MAX_RETRIES = 5;
export const BACKOFF_BASE_MS = 2000;
export const BACKOFF_CAP_MS = 60000;

// ───── EMBEDDING INPUT ──────────────────────────────

export interface IEmbeddingInputRow {
  dhikr: string;
  translation: string | null;
  bless: string | null;
  bless_en: string | null;
  situation_tags: readonly string[];
  categories: readonly ISearchTextCategory[];
}

const labeledLine = (label: string, value: string | null): string[] => {
  if (value === null || value.trim() === "") return [];
  return [`${label}: ${value}`];
};

/** Labeled bilingual embedding text; omits `transliteration` (already covered by keyword search). */
export function buildEmbeddingInput(row: IEmbeddingInputRow): string {
  const categories = [...row.categories]
    .sort(compareCategoryNames)
    .map((category) => `${category.title_ar} / ${category.title_en}`)
    .join("; ");

  return [
    ...labeledLine("Categories", categories),
    ...labeledLine("Situations", row.situation_tags.join(", ")),
    ...labeledLine("Arabic", row.dhikr),
    ...labeledLine("English", row.translation),
    ...labeledLine("Virtue (AR)", row.bless),
    ...labeledLine("Virtue (EN)", row.bless_en),
  ].join("\n");
}

// ───── VECTOR VALIDATION ──────────────────────────────

const embeddingSchema = z.array(z.number()).length(EMBEDDING_DIMENSIONS);

function describeVector(vector: unknown, index: number): string | null {
  if (!Array.isArray(vector)) {
    return `vector ${index} is not an array of numbers`;
  }
  if (vector.length !== EMBEDDING_DIMENSIONS) {
    return `vector ${index} has ${vector.length} dimensions instead of ${EMBEDDING_DIMENSIONS}`;
  }
  const faultAt = vector.findIndex(
    (value) => typeof value !== "number" || !Number.isFinite(value),
  );
  if (faultAt === -1) return null;
  return typeof vector[faultAt] === "number"
    ? `vector ${index} holds a non-finite value at position ${faultAt}`
    : `vector ${index} holds a non-numeric value at position ${faultAt}`;
}

function describeBatchRejection(
  rawVectors: unknown,
  expectedCount: number,
): string {
  const count = (n: number) => `${n} vector${n === 1 ? "" : "s"}`;
  if (!Array.isArray(rawVectors)) {
    return `expected an array of ${count(expectedCount)}`;
  }
  if (rawVectors.length !== expectedCount) {
    return `expected ${count(expectedCount)}, received ${count(rawVectors.length)}`;
  }
  for (let index = 0; index < rawVectors.length; index += 1) {
    const fault = describeVector(rawVectors[index], index);
    if (fault !== null) return fault;
  }
  return "the response does not match the embedding contract";
}

/** Validates count, dimension, finiteness, and non-zero norm before any write; throws on first fault. */
export function validateEmbeddingBatch(
  rawVectors: unknown,
  expectedCount: number,
): number[][] {
  const parsed = z
    .array(embeddingSchema)
    .length(expectedCount)
    .safeParse(rawVectors);
  if (!parsed.success) {
    throw new Error(
      `Embedding batch rejected: ${describeBatchRejection(rawVectors, expectedCount)}.`,
    );
  }

  parsed.data.forEach((vector, index) => {
    // Math.hypot avoids overflow on large finite components.
    const norm = Math.hypot(...vector);
    if (!(norm > 0) || !Number.isFinite(norm)) {
      throw new Error(
        `Embedding batch rejected: vector ${index} has a zero or non-finite norm.`,
      );
    }
  });

  return parsed.data;
}

// ───── RETRY-AFTER HEADER ──────────────────────────────

/** Parses Retry-After (delta-seconds or HTTP-date) to ms from `nowMs`, or null if unusable. */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number,
): number | null {
  if (headerValue === null || headerValue === undefined) return null;
  const value = headerValue.trim();
  if (value === "") return null;

  if (/^\d+$/.test(value)) return Number(value) * 1000;

  // Guard against Date.parse accepting bare numbers like "-5" as years.
  if (!/^[A-Za-z]{3,9}[ ,]/.test(value)) return null;

  const resetAtMs = Date.parse(value);
  if (!Number.isFinite(resetAtMs)) return null;
  return Math.max(0, resetAtMs - nowMs);
}

// ───── ERROR CLASSIFICATION ──────────────────────────────

export interface IRetryVerdict {
  retryable: boolean;
  retryAfterMs: number | null;
  statusCode: number | null;
  /** True when Retry-After exceeds BACKOFF_CAP_MS, so retrying early would only fail again. */
  quotaResetExceeded: boolean;
}

// Connection codes the SDK treats as transient; undici timeout codes share the UND_ERR_ prefix.
const CONNECTION_ERROR_CODES: ReadonlySet<string> = new Set([
  "ConnectionRefused",
  "ConnectionClosed",
  "FailedToOpenSocket",
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
]);

const isConnectionCode = (code: string): boolean =>
  CONNECTION_ERROR_CODES.has(code) || code.startsWith("UND_ERR_");

// Unwrapped fetch timeout names not delivered inside APICallError.
const TIMEOUT_ERROR_NAMES: ReadonlySet<string> = new Set([
  "AbortError",
  "TimeoutError",
  "ResponseAborted",
]);

const hasOwn = (
  value: unknown,
  key: string,
): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && key in value;

function findConnectionCode(error: unknown): string | null {
  const visited = new Set<unknown>();
  let current = error;
  while (hasOwn(current, "code") || hasOwn(current, "cause")) {
    if (visited.has(current)) return null;
    visited.add(current);
    const code = current.code;
    if (typeof code === "string" && isConnectionCode(code)) return code;
    current = current.cause;
  }
  return null;
}

const retryAfterHeaderOf = (
  responseHeaders: Readonly<Record<string, string>> | undefined,
): string | undefined => {
  if (!responseHeaders) return undefined;
  const entry = Object.entries(responseHeaders).find(
    ([name]) => name.toLowerCase() === "retry-after",
  );
  return entry?.[1];
};

/** Classifies SDK HTTP errors or transient connection/timeout failures in the cause chain. */
export function classifyRetryableError(
  error: unknown,
  nowMs: number = Date.now(),
): IRetryVerdict {
  if (APICallError.isInstance(error)) {
    const statusCode = error.statusCode ?? null;
    const retryAfterMs = parseRetryAfterMs(
      retryAfterHeaderOf(error.responseHeaders),
      nowMs,
    );
    const retryableStatus =
      statusCode === 408 ||
      statusCode === 429 ||
      (statusCode !== null && statusCode >= 500);
    return {
      retryable: error.isRetryable || retryableStatus,
      retryAfterMs,
      statusCode,
      quotaResetExceeded:
        retryAfterMs !== null && retryAfterMs > BACKOFF_CAP_MS,
    };
  }

  const isTimeout =
    error instanceof Error && TIMEOUT_ERROR_NAMES.has(error.name);

  return {
    retryable: isTimeout || findConnectionCode(error) !== null,
    retryAfterMs: null,
    statusCode: null,
    quotaResetExceeded: false,
  };
}

// ───── BACKOFF ──────────────────────────────

/** Wait before 1-based retry `attempt`: clamped Retry-After or 50–100% jittered exponential backoff. */
export function computeBackoffMs(
  attempt: number,
  retryAfterMs: number | null,
  randomFn: () => number = Math.random,
): number {
  if (retryAfterMs !== null) {
    return Math.min(BACKOFF_CAP_MS, Math.max(0, retryAfterMs));
  }
  const nominalMs = Math.min(
    BACKOFF_CAP_MS,
    BACKOFF_BASE_MS * 2 ** (attempt - 1),
  );
  return nominalMs * (0.5 + 0.5 * randomFn());
}

// ───── RETRIED REQUEST ──────────────────────────────

export interface IRetryHooks {
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Runs `request` with up to MAX_RETRIES retries; stops immediately when Retry-After exceeds the cap. */
export async function callWithRetry<T>(
  request: () => Promise<T>,
  what: string,
  hooks: IRetryHooks = {},
): Promise<{ value: T; retries: number }> {
  const sleep = hooks.sleep ?? defaultSleep;

  for (let retries = 0; ; retries += 1) {
    try {
      return { value: await request(), retries };
    } catch (error) {
      const verdict = classifyRetryableError(
        error,
        hooks.now?.() ?? Date.now(),
      );
      const reason = describeError(error);

      if (!verdict.retryable) {
        throw new Error(`${what} failed and will not be retried: ${reason}.`, {
          cause: error,
        });
      }
      if (verdict.quotaResetExceeded) {
        const waitSeconds = Math.round((verdict.retryAfterMs ?? 0) / 1000);
        throw new Error(
          `${what} stopped: the provider asks for a ${waitSeconds} seconds wait, past the ${BACKOFF_CAP_MS / 1000} seconds this pipeline waits at most.`,
          { cause: error },
        );
      }
      if (retries >= MAX_RETRIES) {
        throw new Error(
          `${what} failed after ${MAX_RETRIES} retries: ${reason}.`,
          {
            cause: error,
          },
        );
      }

      await sleep(
        computeBackoffMs(retries + 1, verdict.retryAfterMs, hooks.random),
      );
    }
  }
}

// ───── RUN SETTINGS ──────────────────────────────

interface ISettingRule {
  label: string;
  requirement: string;
  fallback: number;
  accepts: (value: number) => boolean;
}

const BATCH_SIZE_RULE: ISettingRule = {
  label: "Batch size",
  requirement: `an integer from ${MIN_BATCH_SIZE} to ${MAX_BATCH_SIZE}`,
  fallback: DEFAULT_BATCH_SIZE,
  accepts: (value) =>
    Number.isInteger(value) &&
    value >= MIN_BATCH_SIZE &&
    value <= MAX_BATCH_SIZE,
};

const DELAY_RULE: ISettingRule = {
  label: "Delay",
  requirement: "an integer of 0 or more milliseconds",
  fallback: DEFAULT_DELAY_MS,
  accepts: (value) => Number.isInteger(value) && value >= 0,
};

function resolveSetting(
  rule: ISettingRule,
  value: number | undefined,
  received: string | undefined,
): number {
  const setting = value ?? rule.fallback;
  if (rule.accepts(setting)) return setting;

  // Quote raw CLI input back so values like "12.5" read as typed.
  const shown =
    received === undefined ? String(setting) : JSON.stringify(received);
  throw new Error(
    `${rule.label} must be ${rule.requirement} (received ${shown})`,
  );
}

export function resolveBatchSize(
  value: number | undefined,
  received?: string,
): number {
  return resolveSetting(BATCH_SIZE_RULE, value, received);
}

export function resolveDelayMs(
  value: number | undefined,
  received?: string,
): number {
  return resolveSetting(DELAY_RULE, value, received);
}

// ───── PIPELINE ──────────────────────────────

export interface IEmbeddingTargetRow {
  id: string;
  dhikr: string;
  translation: string | null;
  bless: string | null;
  bless_en: string | null;
  situation_tags: string[];
  search_text: string;
  categories: ISearchTextCategory[];
}

export interface IEmbeddingRepository {
  fetchTargetRows(options: { force: boolean }): Promise<IEmbeddingTargetRow[]>;
  /** Writes vectors only where `search_text` still matches, skipping rows changed mid-run. */
  saveBatch(
    items: ReadonlyArray<{ id: string; search_text: string; vector: number[] }>,
  ): Promise<{
    saved: number;
    skippedStale: number;
  }>;
}

export interface IEmbeddingRunOptions {
  dryRun: boolean;
  force: boolean;
  batchSize?: number;
  delayMs?: number;
  embedBatch: (texts: string[]) => Promise<unknown>;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
  onBatchProgress?: (info: {
    batchIndex: number;
    totalBatches: number;
    saved: number;
    skippedStale: number;
  }) => void;
}

export interface IEmbeddingRunSummary {
  mode: "dry-run" | "live";
  force: boolean;
  batchSize: number;
  delayMs: number;
  targetRows: number;
  maxInputChars: number;
  batches: number;
  /** Includes retries. */
  apiCalls: number;
  retries: number;
  saved: number;
  skippedStale: number;
  elapsedMs: number;
}

function assertInputLengths(
  rows: readonly IEmbeddingTargetRow[],
  inputs: readonly string[],
): void {
  const tooLong = rows
    .map((row, index) => ({ id: row.id, length: inputs[index]?.length ?? 0 }))
    .filter((row) => row.length > MAX_INPUT_CHARS);
  if (tooLong.length === 0) return;

  const listing = tooLong
    .map(
      (row) =>
        `${row.id} (${row.length} characters, longer than ${MAX_INPUT_CHARS})`,
    )
    .join(", ");
  throw new Error(
    `Embedding input is too long for ${tooLong.length} row${tooLong.length === 1 ? "" : "s"}: ${listing}`,
  );
}

/** Embeds target rows in batches, persisting each validated batch before sleeping so re-runs resume. */
export async function runEmbeddingPipeline(
  repo: IEmbeddingRepository,
  options: IEmbeddingRunOptions,
): Promise<IEmbeddingRunSummary> {
  const batchSize = resolveBatchSize(options.batchSize);
  const delayMs = resolveDelayMs(options.delayMs);
  const now = options.now ?? Date.now;
  const startedMs = now();

  const rows = await repo.fetchTargetRows({ force: options.force });
  const inputs = rows.map((row) => buildEmbeddingInput(row));
  assertInputLengths(rows, inputs);

  const totalBatches = Math.ceil(rows.length / batchSize);
  const summary: IEmbeddingRunSummary = {
    mode: options.dryRun ? "dry-run" : "live",
    force: options.force,
    batchSize,
    delayMs,
    targetRows: rows.length,
    maxInputChars: inputs.reduce(
      (longest, text) => Math.max(longest, text.length),
      0,
    ),
    batches: totalBatches,
    apiCalls: 0,
    retries: 0,
    saved: 0,
    skippedStale: 0,
    elapsedMs: 0,
  };
  const finish = (): IEmbeddingRunSummary => ({
    ...summary,
    elapsedMs: Math.max(0, Math.round(now() - startedMs)),
  });

  if (options.dryRun) return finish();

  const sleep = options.sleep ?? defaultSleep;
  const hooks: IRetryHooks = { sleep, random: options.random, now };
  let lastBatch: { saved: number; skippedStale: number } = {
    saved: 0,
    skippedStale: 0,
  };

  for (let batchIndex = 0; batchIndex < totalBatches; batchIndex += 1) {
    const batchRows = rows.slice(
      batchIndex * batchSize,
      (batchIndex + 1) * batchSize,
    );
    const batchTexts = inputs.slice(
      batchIndex * batchSize,
      (batchIndex + 1) * batchSize,
    );

    try {
      const { value: rawVectors, retries } = await callWithRetry(
        () => options.embedBatch(batchTexts),
        `Embedding batch ${batchIndex + 1} of ${totalBatches}`,
        hooks,
      );
      summary.apiCalls += 1 + retries;
      summary.retries += retries;

      const vectors = validateEmbeddingBatch(rawVectors, batchRows.length);
      const outcome = await repo.saveBatch(
        batchRows.map((row, index) => ({
          id: row.id,
          search_text: row.search_text,
          vector: vectors[index] ?? [],
        })),
      );
      summary.saved += outcome.saved;
      summary.skippedStale += outcome.skippedStale;
      lastBatch = outcome;
    } catch (error) {
      // Include saved count so the operator knows how much a re-run skips.
      const reason = describeError(error).trimEnd().replace(/\.*$/, "");
      const rowsWord = summary.saved === 1 ? "row was" : "rows were";
      throw new Error(
        `${reason}. ${summary.saved} of ${rows.length} ${rowsWord} saved; run the command again to embed the rest.`,
        { cause: error },
      );
    }

    options.onBatchProgress?.({
      batchIndex,
      totalBatches,
      saved: lastBatch.saved,
      skippedStale: lastBatch.skippedStale,
    });

    if (batchIndex < totalBatches - 1) await sleep(delayMs);
  }

  return finish();
}

// ───── STORED VECTOR TEXT ──────────────────────────────

/** Parses a pgvector text literal (`[0.1,0.2,...]`), returning null if malformed. */
export function parsePgVector(text: string): unknown {
  if (!text.trim().startsWith("[")) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
