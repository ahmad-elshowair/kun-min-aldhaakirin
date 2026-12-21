import { APICallError } from "ai";
import { z } from "zod";
import { compareCategoryNames, type ISearchTextCategory } from "./corpus";

// ───── CONSTANTS ──────────────────────────────

export const EMBEDDING_MODEL = "gemini-embedding-001";
export const EMBEDDING_DIMENSIONS = 768;
export const EMBEDDING_TASK_TYPE = "RETRIEVAL_DOCUMENT";
export const QUERY_EMBEDDING_TASK_TYPE = "RETRIEVAL_QUERY";
export const MIN_BATCH_SIZE = 10;
export const DEFAULT_BATCH_SIZE = 12;
export const MAX_BATCH_SIZE = 15;
export const DEFAULT_DELAY_MS = 1500;
// The model caps one value at 2,048 tokens. A character count is checked first
// because it costs nothing, while an over-long value fails its whole batch with
// a request that cannot be retried.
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
  // An empty label teaches the model nothing, so a line is written only when it has content.
  if (value === null || value.trim() === "") return [];
  return [`${label}: ${value}`];
};

/**
 * The text one Dhikr is embedded as: a labeled bilingual template of its
 * Categories, Situations, Arabic, English, and optional Virtues. The phonetic
 * transliteration is left out on purpose; keyword search already indexes it.
 */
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

/** What is wrong with one returned vector, or null when its shape is sound. */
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

/**
 * Checks a whole provider response before any of it is written: one vector per
 * value requested, each of the column's width, finite throughout, and with a
 * norm the cosine distance can be computed from. Throws on the first fault.
 */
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
    // hypot cannot overflow on values whose norm fits a double; infinity here means the norm itself does not.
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

/**
 * The wait a Retry-After header asks for, in milliseconds from `nowMs`; null
 * when the header is absent or says nothing usable.
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number,
): number | null {
  if (headerValue === null || headerValue === undefined) return null;
  const value = headerValue.trim();
  if (value === "") return null;

  if (/^\d+$/.test(value)) return Number(value) * 1000;

  // Every HTTP-date starts with a weekday. Without that guard Date.parse would
  // accept stray numbers such as "-5" as a year and invent a wait from them.
  if (!/^[A-Za-z]{3,9}[ ,]/.test(value)) return null;

  const resetAtMs = Date.parse(value);
  if (!Number.isFinite(resetAtMs)) return null;
  // A date already passed asks for no wait, not for a negative one.
  return Math.max(0, resetAtMs - nowMs);
}

// ───── ERROR CLASSIFICATION ──────────────────────────────

export interface IRetryVerdict {
  retryable: boolean;
  retryAfterMs: number | null;
  statusCode: number | null;
  /** The provider's own wait is past the pipeline's cap, so retrying sooner would only be refused again. */
  quotaResetExceeded: boolean;
}

// The codes the SDK treats as a dropped connection; every undici timeout code shares its prefix.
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

// The names fetch gives a timeout. The SDK hands these back unwrapped, so they
// never arrive inside an APICallError.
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

/** The first connection code on an error's cause chain, or null when there is none. */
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

/**
 * Whether a failed request may be repeated, and how long to wait first. An SDK
 * error carries the HTTP verdict; anything else is repeated only when a
 * connection code or a timeout in its cause chain says the failure was transient.
 */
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

/**
 * How long to wait before retry attempt `attempt` (counted from 1): the wait the
 * provider asked for, or an exponential backoff with jitter that never exceeds
 * half to all of its nominal delay.
 */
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

// ───── RETRYED REQUEST ──────────────────────────────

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

/**
 * Runs one provider request and repeats it while the failure is one a retry can
 * fix, at most MAX_RETRIES times, waiting what Retry-After asks for or a
 * jittered exponential backoff. A wait past the cap ends the run at once: every
 * retry would be refused the same way until the quota resets.
 */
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

  // A command-line flag arrives as text; it is quoted back so "12.5" is seen as typed.
  const shown =
    received === undefined ? String(setting) : JSON.stringify(received);
  throw new Error(
    `${rule.label} must be ${rule.requirement} (received ${shown})`,
  );
}

/** The batch size a run uses: an integer from ten to fifteen, twelve by default. */
export function resolveBatchSize(
  value: number | undefined,
  received?: string,
): number {
  return resolveSetting(BATCH_SIZE_RULE, value, received);
}

/** The pacing delay a run uses: a whole number of milliseconds, 1500 by default. */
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
  /** Every row to embed: all of them under `force`, otherwise those still missing a vector. */
  fetchTargetRows(options: { force: boolean }): Promise<IEmbeddingTargetRow[]>;
  /**
   * Stores one batch of vectors. Each row is written only while its
   * `search_text` still equals the one the vector was built from, so a row
   * changed by a concurrent seed is skipped and reported instead of receiving a
   * stale vector.
   */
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
  /** Validated as an integer from ten to fifteen; the final batch may be smaller. */
  batchSize?: number;
  /** Pacing wait between two batches; validated as an integer of 0 or more. */
  delayMs?: number;
  embedBatch: (texts: string[]) => Promise<unknown>;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
  /** Called after a batch is stored; `saved` and `skippedStale` count that batch alone. */
  onBatchProgress?: (info: {
    /** Zero-based position of the batch that was just stored. */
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
  /** Rows in this run's scope: every row under `force`, otherwise those still missing a vector. */
  targetRows: number;
  maxInputChars: number;
  batches: number;
  /** Requests sent to the provider, retries included: what the quota pays for. */
  apiCalls: number;
  retries: number;
  saved: number;
  skippedStale: number;
  elapsedMs: number;
}

/** Refuses any input past the character limit, naming the row, before a single request is paid for. */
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

/**
 * Embeds the repository's target rows in bounded batches and stores each batch
 * as soon as it validates, so a failed or interrupted run keeps every earlier
 * batch and the next incremental run continues from where it stopped. A dry run
 * reads the target rows, checks their input, and reports what it would send.
 */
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
      // The failure's message alone would not say how far the run got, which decides what a re-run will do.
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

    // No wait after the last batch: nothing follows it.
    if (batchIndex < totalBatches - 1) await sleep(delayMs);
  }

  return finish();
}

// ───── STORED VECTOR TEXT ──────────────────────────────

/**
 * Reads the text a select returns for a vector column, `[0.1,0.2,...]`. Returns
 * null for anything that is not a JSON array, so a damaged value is refused
 * instead of being read as a vector.
 */
export function parsePgVector(text: string): unknown {
  if (!text.trim().startsWith("[")) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
