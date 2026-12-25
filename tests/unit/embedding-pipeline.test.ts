// @vitest-environment node
import { APICallError } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BACKOFF_BASE_MS,
  BACKOFF_CAP_MS,
  DEFAULT_BATCH_SIZE,
  DEFAULT_DELAY_MS,
  MAX_INPUT_CHARS,
  MAX_RETRIES,
  buildEmbeddingInput,
  classifyRetryableError,
  computeBackoffMs,
  parsePgVector,
  parseRetryAfterMs,
  resolveBatchSize,
  resolveDelayMs,
  runEmbeddingPipeline,
  validateEmbeddingBatch,
  type IEmbeddingRepository,
  type IEmbeddingRunOptions,
  type IEmbeddingTargetRow,
} from "../../scripts/lib/embedding-engine";
import { EMBEDDING_DIMENSIONS } from "../../src/constants/dhikr-finder";
import { parseEmbedArgs } from "../../scripts/embed-adhkar";

afterEach(() => {
  vi.restoreAllMocks();
});

// ───── FIXTURES ──────────────────────────────

const vector = (fill: number): number[] =>
  Array.from({ length: EMBEDDING_DIMENSIONS }, () => fill);

const providerUrl =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents";

/** A real SDK error, built the way the provider's response handler builds it. */
function apiError(fields: {
  message?: string;
  statusCode?: number;
  responseHeaders?: Record<string, string>;
  isRetryable?: boolean;
  cause?: unknown;
}): APICallError {
  return new APICallError({
    message: "provider error",
    url: providerUrl,
    requestBodyValues: {},
    ...fields,
  });
}

// A fixed clock one second past a whole minute, so HTTP-date results are exact.
const NOW_MS = Date.UTC(2026, 11, 20, 12, 0, 1);

// ───── EMBEDDING INPUT ──────────────────────────────

describe("buildEmbeddingInput", () => {
  const categories = [
    { name: "protection", title_ar: "أذكار الحماية والاستعاذة", title_en: "Protection & Refuge" },
    { name: "morning", title_ar: "أذكار الصباح", title_en: "Morning Adhkar" },
  ];

  it("writes the labeled bilingual template with categories ordered by name", () => {
    const text = buildEmbeddingInput({
      dhikr: "أَعُوذُ بِكَلِمَاتِ اللهِ التَّامَّاتِ",
      translation: "I seek refuge in the Perfect Words of Allah",
      bless: "مَنْ قَالَهُنَّ مَاتَ يَوْمَهُ عَلَى الفِطْرَةِ",
      bless_en: "Whoever says them dies that day upon the fitrah",
      situation_tags: ["morning", "protection", "صباح"],
      categories,
    });

    expect(text).toBe(
      [
        "Categories: أذكار الصباح / Morning Adhkar; أذكار الحماية والاستعاذة / Protection & Refuge",
        "Situations: morning, protection, صباح",
        "Arabic: أَعُوذُ بِكَلِمَاتِ اللهِ التَّامَّاتِ",
        "English: I seek refuge in the Perfect Words of Allah",
        "Virtue (AR): مَنْ قَالَهُنَّ مَاتَ يَوْمَهُ عَلَى الفِطْرَةِ",
        "Virtue (EN): Whoever says them dies that day upon the fitrah",
      ].join("\n"),
    );
  });

  it("omits a Virtue line when its value is null or blank", () => {
    const text = buildEmbeddingInput({
      dhikr: "سُبْحَانَ اللهِ",
      translation: "Glory is to Allah",
      bless: null,
      bless_en: "   ",
      situation_tags: ["تسبيح"],
      categories,
    });

    expect(text).toBe(
      [
        "Categories: أذكار الصباح / Morning Adhkar; أذكار الحماية والاستعاذة / Protection & Refuge",
        "Situations: تسبيح",
        "Arabic: سُبْحَانَ اللهِ",
        "English: Glory is to Allah",
      ].join("\n"),
    );
  });

  it("drops a category list or translation that has no content", () => {
    const text = buildEmbeddingInput({
      dhikr: "لَا إِلَهَ إِلَّا اللهُ",
      translation: null,
      bless: null,
      bless_en: null,
      situation_tags: ["ذكر"],
      categories: [],
    });

    expect(text).toBe(
      ["Situations: ذكر", "Arabic: لَا إِلَهَ إِلَّا اللهُ"].join("\n"),
    );
  });

  it("never carries the transliteration, which keyword search already indexes", () => {
    const text = buildEmbeddingInput({
      dhikr: "اللهُ أَكْبَرُ",
      translation: "Allah is the Greatest",
      bless: null,
      bless_en: null,
      situation_tags: ["تكبير"],
      categories,
    });

    expect(text).not.toContain("transliteration");
    expect(text).not.toMatch(/Allahu akbar/i);
  });
});

// ───── VECTOR VALIDATION ──────────────────────────────

describe("validateEmbeddingBatch", () => {
  it("returns the vectors when the count, dimensions, and values are sound", () => {
    const vectors = [vector(0.5), vector(-0.25)];

    expect(validateEmbeddingBatch(vectors, 2)).toEqual(vectors);
  });

  it("rejects a count that differs from the batch it was requested for", () => {
    expect(() => validateEmbeddingBatch([vector(0.5)], 2)).toThrow(
      /expected 2 vectors, received 1/,
    );
    expect(() => validateEmbeddingBatch([vector(0.5), vector(0.5)], 1)).toThrow(
      /expected 1 vectors?, received 2/,
    );
  });

  it.each([767, 769, 3072])("rejects a vector of %i dimensions", (size) => {
    const wrong = Array.from({ length: size }, () => 0.1);

    expect(() => validateEmbeddingBatch([wrong], 1)).toThrow(
      new RegExp(`vector 0 has ${size} dimensions instead of ${EMBEDDING_DIMENSIONS}`),
    );
  });

  it("names the vector at fault when it is not the first", () => {
    expect(() =>
      validateEmbeddingBatch([vector(0.5), Array.from({ length: 3 }, () => 0.5)], 2),
    ).toThrow(/vector 1 has 3 dimensions/);
  });

  it.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
  ])("rejects a vector holding %s", (_label, value) => {
    const invalid = vector(0.5);
    invalid[400] = value;

    expect(() => validateEmbeddingBatch([invalid], 1)).toThrow(
      /vector 0 holds a non-finite value at position 400/,
    );
  });

  it("rejects a value that is not a number", () => {
    const invalid: unknown[] = vector(0.5);
    invalid[10] = "0.5";

    expect(() => validateEmbeddingBatch([invalid], 1)).toThrow(
      /vector 0 holds a non-numeric value at position 10/,
    );
  });

  it("rejects a zero vector, whose cosine distance is undefined", () => {
    expect(() => validateEmbeddingBatch([vector(0.5), vector(0)], 2)).toThrow(
      /vector 1 has a zero or non-finite norm/,
    );
  });

  it("rejects a vector whose norm overflows to infinity", () => {
    expect(() =>
      validateEmbeddingBatch([vector(Number.MAX_VALUE)], 1),
    ).toThrow(/vector 0 has a zero or non-finite norm/);
  });

  it("rejects a response that is not an array of vectors", () => {
    expect(() => validateEmbeddingBatch(null, 1)).toThrow(/expected an array of 1 vectors?/);
    expect(() => validateEmbeddingBatch("0.1,0.2", 1)).toThrow(/expected an array of 1 vectors?/);
  });
});

// ───── RETRY-AFTER HEADER ──────────────────────────────

describe("parseRetryAfterMs", () => {
  it("reads delta-seconds", () => {
    expect(parseRetryAfterMs("30", NOW_MS)).toBe(30000);
    expect(parseRetryAfterMs(" 120 ", NOW_MS)).toBe(120000);
  });

  it("reads an HTTP-date as the time left until it", () => {
    expect(
      parseRetryAfterMs("Sun, 20 Dec 2026 12:00:05 GMT", NOW_MS),
    ).toBe(4000);
  });

  it("clamps an HTTP-date already in the past to no wait", () => {
    expect(
      parseRetryAfterMs("Sun, 20 Dec 2026 11:59:00 GMT", NOW_MS),
    ).toBe(0);
  });

  it.each([null, undefined, "", "soon", "Sun, 99 Dec 2026 12:00:05 GMT", "-5", "1.5"])(
    "returns null for %j, which says nothing usable",
    (header) => {
      expect(parseRetryAfterMs(header, NOW_MS)).toBeNull();
    },
  );
});

// ───── ERROR CLASSIFICATION ──────────────────────────────

describe("classifyRetryableError", () => {
  it("trusts an SDK error that says the request can be repeated", () => {
    expect(classifyRetryableError(apiError({ statusCode: 429, isRetryable: true }), NOW_MS)).toEqual(
      { retryable: true, retryAfterMs: null, statusCode: 429, quotaResetExceeded: false },
    );
  });

  it.each([408, 500, 503, 599])("retries HTTP %i from the status code alone", (statusCode) => {
    // isRetryable is left out on purpose: the verdict must not hang on one flag.
    const error = apiError({ statusCode, isRetryable: false });

    expect(classifyRetryableError(error, NOW_MS)).toMatchObject({
      retryable: true,
      statusCode,
    });
  });

  it.each([400, 401, 403, 404, 422])("does not retry HTTP %i", (statusCode) => {
    expect(classifyRetryableError(apiError({ statusCode, isRetryable: false }), NOW_MS)).toEqual(
      { retryable: false, retryAfterMs: null, statusCode, quotaResetExceeded: false },
    );
  });

  it("reads Retry-Whatever header case the provider sent", () => {
    const error = apiError({
      statusCode: 429,
      isRetryable: true,
      responseHeaders: { "Retry-After": "20" },
    });

    expect(classifyRetryableError(error, NOW_MS).retryAfterMs).toBe(20000);
  });

  it("reads an HTTP-date Retry-After against the clock it is given", () => {
    const error = apiError({
      statusCode: 429,
      isRetryable: true,
      responseHeaders: { "retry-after": "Sun, 20 Dec 2026 12:00:31 GMT" },
    });

    expect(classifyRetryableError(error, NOW_MS)).toMatchObject({
      retryAfterMs: 30000,
      quotaResetExceeded: false,
    });
  });

  it("flags a wait past the cap, because retrying sooner would be refused again", () => {
    const error = apiError({
      statusCode: 429,
      isRetryable: true,
      responseHeaders: { "retry-after": "90" },
    });

    expect(classifyRetryableError(error, NOW_MS)).toEqual({
      retryable: true,
      retryAfterMs: 90000,
      statusCode: 429,
      quotaResetExceeded: true,
    });
  });

  it("retries the SDK's own wrapper around a dropped connection", () => {
    const socket = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
    const error = apiError({ cause: socket, isRetryable: true });

    expect(classifyRetryableError(error, NOW_MS)).toMatchObject({
      retryable: true,
      statusCode: null,
    });
  });

  it.each(["ECONNRESET", "ETIMEDOUT", "ECONNREFUSED", "EPIPE", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT"])(
    "retries a raw fetch failure whose cause carries %s, as an older SDK or a custom fetch throws it",
    (code) => {
      const cause = Object.assign(new Error("socket hung up"), { code });
      const error = new TypeError("fetch failed", { cause });

      expect(APICallError.isInstance(error)).toBe(false);
      expect(classifyRetryableError(error, NOW_MS)).toEqual({
        retryable: true,
        retryAfterMs: null,
        statusCode: null,
        quotaResetExceeded: false,
      });
    },
  );

  it("retries a connection cut mid-response, which fetch reports as terminated", () => {
    const socket = Object.assign(new Error("other side closed"), {
      code: "UND_ERR_SOCKET",
    });
    const error = new TypeError("terminated", { cause: socket });

    expect(classifyRetryableError(error, NOW_MS).retryable).toBe(true);
  });

  it("retries a timeout abort, which the SDK passes through unwrapped", () => {
    for (const name of ["AbortError", "TimeoutError"]) {
      const timeout = new Error(`The operation was aborted (${name})`);
      timeout.name = name;

      expect(classifyRetryableError(timeout, NOW_MS).retryable).toBe(true);
    }
  });

  it.each([
    ["a fetch failure that carries no cause", new TypeError("fetch failed")],
    ["a plain error", new Error("Invalid value at values[0]")],
    [
      "a cause with a code that is not a connection error",
      new TypeError("fetch failed", {
        cause: Object.assign(new Error("bad cert"), { code: "CERT_HAS_EXPIRED" }),
      }),
    ],
    [
      "an aggregate of failures that names no code on the chain",
      new TypeError("fetch failed", {
        cause: new AggregateError([new Error("attempt failed")]),
      }),
    ],
  ])("does not retry %s", (_label, error) => {
    expect(classifyRetryableError(error, NOW_MS)).toEqual({
      retryable: false,
      retryAfterMs: null,
      statusCode: null,
      quotaResetExceeded: false,
    });
  });
});

// ───── BACKOFF ──────────────────────────────

describe("computeBackoffMs", () => {
  it("waits exactly what the provider asked for, inside the cap", () => {
    expect(computeBackoffMs(1, 30000)).toBe(30000);
    expect(computeBackoffMs(1, 90000)).toBe(BACKOFF_CAP_MS);
    expect(computeBackoffMs(1, 0)).toBe(0);
  });

  it("doubles the base delay per attempt and scales it by the random draw", () => {
    const atFull = (attempt: number) => computeBackoffMs(attempt, null, () => 1);
    const atHalf = (attempt: number) => computeBackoffMs(attempt, null, () => 0);

    expect(atFull(1)).toBe(BACKOFF_BASE_MS);
    expect(atHalf(1)).toBe(BACKOFF_BASE_MS / 2);
    expect([2, 3, 4, 5].map(atFull)).toEqual([4000, 8000, 16000, 32000]);
    expect([2, 3, 4, 5].map(atHalf)).toEqual([2000, 4000, 8000, 16000]);
  });

  it("never waits past the cap, however many attempts and draws", () => {
    expect(computeBackoffMs(6, null, () => 1)).toBe(BACKOFF_CAP_MS);
    expect(computeBackoffMs(20, null, () => 1)).toBe(BACKOFF_CAP_MS);
    expect(computeBackoffMs(20, null, () => 0)).toBe(BACKOFF_CAP_MS / 2);
  });

  it("always waits at least half the nominal delay and at most all of it", () => {
    for (let attempt = 1; attempt <= 8; attempt += 1) {
      for (const draw of [0, 0.25, 0.5, 0.75, 0.999]) {
        const wait = computeBackoffMs(attempt, null, () => draw);
        const nominal = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** (attempt - 1));

        expect(wait).toBeGreaterThanOrEqual(nominal / 2);
        expect(wait).toBeLessThanOrEqual(nominal);
      }
    }
  });
});

// ───── PIPELINE FIXTURES ──────────────────────────────

const targetRow = (
  index: number,
  overrides: Partial<IEmbeddingTargetRow> = {},
): IEmbeddingTargetRow => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  dhikr: `ذِكْرُ رَقْمٍ ${index}`,
  translation: `Remembrance ${index}`,
  bless: null,
  bless_en: null,
  situation_tags: ["ذكر"],
  search_text: `ذكر رقم ${index}`,
  categories: [],
  ...overrides,
});

const targetRows = (count: number): IEmbeddingTargetRow[] =>
  Array.from({ length: count }, (_unused, index) => targetRow(index + 1));

/** A database that remembers which rows hold a vector and can pretend a row changed mid-run. */
function fakeEmbeddingRepository(rows: IEmbeddingTargetRow[]) {
  const embedded = new Set<string>();
  const stale = new Set<string>();
  const saveCalls: Array<ReadonlyArray<{ id: string }>> = [];
  const fetchCalls: Array<{ force: boolean }> = [];

  const repo: IEmbeddingRepository = {
    async fetchTargetRows(options) {
      fetchCalls.push(options);
      return options.force ? rows : rows.filter((row) => !embedded.has(row.id));
    },
    async saveBatch(items) {
      saveCalls.push(items);
      const fresh = items.filter((item) => !stale.has(item.id));
      for (const item of fresh) embedded.add(item.id);
      return { saved: fresh.length, skippedStale: items.length - fresh.length };
    },
  };

  return { repo, embedded, stale, saveCalls, fetchCalls };
}

function pipelineOptions(overrides: Partial<IEmbeddingRunOptions> = {}) {
  const slept: number[] = [];
  const embedBatch = vi.fn(async (texts: string[]) => texts.map(() => vector(0.5)));
  const options: IEmbeddingRunOptions = {
    dryRun: false,
    force: false,
    embedBatch,
    sleep: async (ms) => {
      slept.push(ms);
    },
    // A fixed middle draw keeps every jittered delay predictable.
    random: () => 0.5,
    now: () => NOW_MS,
    ...overrides,
  };
  return { options, slept, embedBatch };
}

const rateLimited = (retryAfter: string): APICallError =>
  apiError({
    message: "Resource has been exhausted",
    statusCode: 429,
    isRetryable: true,
    responseHeaders: { "retry-after": retryAfter },
  });

const unavailable = (): APICallError =>
  apiError({ message: "The service is currently unavailable.", statusCode: 503, isRetryable: true });

// ───── RUN SETTINGS ──────────────────────────────

describe("resolveBatchSize", () => {
  it("defaults to twelve and accepts both ends of the allowed range", () => {
    expect(resolveBatchSize(undefined)).toBe(DEFAULT_BATCH_SIZE);
    expect(resolveBatchSize(10)).toBe(10);
    expect(resolveBatchSize(15)).toBe(15);
  });

  it.each([9, 16, 0, -12, 12.5, Number.NaN])("rejects %s", (size) => {
    expect(() => resolveBatchSize(size)).toThrow(/integer from 10 to 15/);
  });
});

describe("resolveDelayMs", () => {
  it("defaults to 1500 ms and accepts zero", () => {
    expect(resolveDelayMs(undefined)).toBe(DEFAULT_DELAY_MS);
    expect(resolveDelayMs(0)).toBe(0);
  });

  it.each([-1, 1.5, Number.NaN])("rejects %s", (delay) => {
    expect(() => resolveDelayMs(delay)).toThrow(/integer of 0 or more milliseconds/);
  });
});

// ───── PIPELINE RUN ──────────────────────────────

describe("runEmbeddingPipeline", () => {
  it("dry-run reports the pending rows and the longest input without calling the provider or writing", async () => {
    const rows = targetRows(30);
    const database = fakeEmbeddingRepository(rows);
    for (const row of rows.slice(0, 12)) database.embedded.add(row.id);
    const { options, slept, embedBatch } = pipelineOptions({ dryRun: true });

    const summary = await runEmbeddingPipeline(database.repo, options);

    expect(summary).toMatchObject({
      mode: "dry-run",
      targetRows: 18,
      batches: 2,
      apiCalls: 0,
      saved: 0,
      skippedStale: 0,
    });
    expect(summary.maxInputChars).toBe(
      Math.max(...rows.slice(12).map((row) => buildEmbeddingInput(row).length)),
    );
    expect(embedBatch).not.toHaveBeenCalled();
    expect(database.saveCalls).toEqual([]);
    expect(slept).toEqual([]);
  });

  it("dry-run with --force counts every row, embedded or not", async () => {
    const rows = targetRows(30);
    const database = fakeEmbeddingRepository(rows);
    for (const row of rows) database.embedded.add(row.id);
    const { options } = pipelineOptions({ dryRun: true, force: true });

    const summary = await runEmbeddingPipeline(database.repo, options);

    expect(summary).toMatchObject({ mode: "dry-run", force: true, targetRows: 30, batches: 3 });
    expect(database.fetchCalls).toEqual([{ force: true }]);
  });

  it("incremental run embeds only the rows still missing a vector", async () => {
    const rows = targetRows(30);
    const database = fakeEmbeddingRepository(rows);
    const embeddedBefore = rows.slice(0, 12).map((row) => row.id);
    for (const id of embeddedBefore) database.embedded.add(id);
    const { options } = pipelineOptions();

    const summary = await runEmbeddingPipeline(database.repo, options);

    expect(database.fetchCalls).toEqual([{ force: false }]);
    expect(summary).toMatchObject({
      mode: "live",
      targetRows: 18,
      batches: 2,
      apiCalls: 2,
      retries: 0,
      saved: 18,
      skippedStale: 0,
    });
    expect(database.saveCalls.map((items) => items.length)).toEqual([12, 6]);
    expect(database.saveCalls.flat().map((item) => item.id)).toEqual(
      rows.slice(12).map((row) => row.id),
    );
  });

  it("makes no provider call and no write when nothing is pending", async () => {
    const rows = targetRows(12);
    const database = fakeEmbeddingRepository(rows);
    for (const row of rows) database.embedded.add(row.id);
    const { options, slept, embedBatch } = pipelineOptions();

    const summary = await runEmbeddingPipeline(database.repo, options);

    expect(summary).toMatchObject({ targetRows: 0, batches: 0, apiCalls: 0, saved: 0, maxInputChars: 0 });
    expect(embedBatch).not.toHaveBeenCalled();
    expect(database.saveCalls).toEqual([]);
    expect(slept).toEqual([]);
  });

  it("--force re-embeds rows that already hold a vector", async () => {
    const rows = targetRows(12);
    const database = fakeEmbeddingRepository(rows);
    for (const row of rows) database.embedded.add(row.id);
    const { options } = pipelineOptions({ force: true });

    const summary = await runEmbeddingPipeline(database.repo, options);

    expect(database.fetchCalls).toEqual([{ force: true }]);
    expect(summary).toMatchObject({ force: true, targetRows: 12, saved: 12 });
    expect(database.saveCalls.flat().map((item) => item.id)).toEqual(rows.map((row) => row.id));
  });

  it("sends each row as the text the template builds for it, beside the search text it was built from", async () => {
    const rows = [
      targetRow(1, { categories: [{ name: "morning", title_ar: "أذكار الصباح", title_en: "Morning Adhkar" }] }),
      targetRow(2, { bless: "ثواب", bless_en: "A reward" }),
    ];
    const database = fakeEmbeddingRepository(rows);
    const { options, embedBatch } = pipelineOptions();

    await runEmbeddingPipeline(database.repo, options);

    expect(embedBatch).toHaveBeenCalledTimes(1);
    expect(embedBatch.mock.calls[0]?.[0]).toEqual(rows.map(buildEmbeddingInput));
    expect(database.saveCalls[0]).toEqual(
      rows.map((row) => ({ id: row.id, search_text: row.search_text, vector: vector(0.5) })),
    );
  });

  it("waits the pacing delay strictly between batches, never after the last", async () => {
    const { repo } = fakeEmbeddingRepository(targetRows(25));
    const { options, slept, embedBatch } = pipelineOptions();

    const summary = await runEmbeddingPipeline(repo, options);

    expect(summary).toMatchObject({ batches: 3, saved: 25 });
    expect(embedBatch.mock.calls.map((call) => call[0].length)).toEqual([12, 12, 1]);
    expect(slept).toEqual([1500, 1500]);
  });

  it("handles a smaller tail batch cleanly", async () => {
    const database = fakeEmbeddingRepository(targetRows(21));
    const { options, slept, embedBatch } = pipelineOptions();

    await runEmbeddingPipeline(database.repo, options);

    expect(embedBatch.mock.calls.map((call) => call[0].length)).toEqual([12, 9]);
    expect(database.saveCalls.map((items) => items.length)).toEqual([12, 9]);
    expect(slept).toEqual([1500]);
  });

  it("honours a batch size chosen inside the range", async () => {
    const { repo } = fakeEmbeddingRepository(targetRows(21));
    const { options, embedBatch } = pipelineOptions({ batchSize: 10 });

    const summary = await runEmbeddingPipeline(repo, options);

    expect(embedBatch.mock.calls.map((call) => call[0].length)).toEqual([10, 10, 1]);
    expect(summary).toMatchObject({ batchSize: 10, batches: 3 });
  });

  it("honours a pacing delay of zero", async () => {
    const { repo } = fakeEmbeddingRepository(targetRows(25));
    const { options, slept } = pipelineOptions({ delayMs: 0 });

    await runEmbeddingPipeline(repo, options);

    expect(slept).toEqual([0, 0]);
  });

  it.each([9, 16])("refuses batch size %s before reading the database", async (batchSize) => {
    const database = fakeEmbeddingRepository(targetRows(12));
    const { options, embedBatch } = pipelineOptions({ batchSize });

    await expect(runEmbeddingPipeline(database.repo, options)).rejects.toThrow(/integer from 10 to 15/);
    expect(database.fetchCalls).toEqual([]);
    expect(embedBatch).not.toHaveBeenCalled();
  });

  it("refuses an input past the character limit before any provider call, naming the row", async () => {
    const rows = [targetRow(1), targetRow(2, { dhikr: "ا".repeat(MAX_INPUT_CHARS) })];
    const database = fakeEmbeddingRepository(rows);
    const { options, slept, embedBatch } = pipelineOptions();

    await expect(runEmbeddingPipeline(database.repo, options)).rejects.toThrow(
      new RegExp(`${rows[1]!.id}[\\s\\S]*${MAX_INPUT_CHARS}`),
    );
    expect(embedBatch).not.toHaveBeenCalled();
    expect(database.saveCalls).toEqual([]);
    expect(slept).toEqual([]);
  });

  it("a dry-run refuses the same input, so the limit is learned before quota is at stake", async () => {
    const rows = [targetRow(1, { dhikr: "ا".repeat(MAX_INPUT_CHARS) })];
    const { repo } = fakeEmbeddingRepository(rows);
    const { options, embedBatch } = pipelineOptions({ dryRun: true });

    await expect(runEmbeddingPipeline(repo, options)).rejects.toThrow(/longer than 6000/);
    expect(embedBatch).not.toHaveBeenCalled();
  });

  it("writes nothing from a batch whose response fails validation", async () => {
    const database = fakeEmbeddingRepository(targetRows(12));
    const { options, embedBatch } = pipelineOptions();
    embedBatch.mockResolvedValueOnce([vector(0.5)]);

    await expect(runEmbeddingPipeline(database.repo, options)).rejects.toThrow(
      /Embedding batch rejected: expected 12 vectors, received 1[\s\S]*0 of 12 rows were saved/,
    );
    expect(embedBatch).toHaveBeenCalledTimes(1);
    expect(database.saveCalls).toEqual([]);
  });

  it("reports rows the database skipped because their text changed during the run", async () => {
    const rows = targetRows(12);
    const database = fakeEmbeddingRepository(rows);
    for (const row of rows.slice(0, 2)) database.stale.add(row.id);
    const { options } = pipelineOptions();

    const summary = await runEmbeddingPipeline(database.repo, options);

    expect(summary).toMatchObject({ saved: 10, skippedStale: 2 });
    expect([...database.embedded].sort()).toEqual(rows.slice(2).map((row) => row.id).sort());
  });

  it("reports progress once per batch, after that batch is saved", async () => {
    const database = fakeEmbeddingRepository(targetRows(14));
    const progress: Array<Record<string, number>> = [];
    const { options } = pipelineOptions({
      onBatchProgress: (info) => {
        progress.push({ ...info, savedSoFar: database.embedded.size });
      },
    });

    await runEmbeddingPipeline(database.repo, options);

    expect(progress).toEqual([
      { batchIndex: 0, totalBatches: 2, saved: 12, skippedStale: 0, savedSoFar: 12 },
      { batchIndex: 1, totalBatches: 2, saved: 2, skippedStale: 0, savedSoFar: 14 },
    ]);
  });

  it("measures the run on the clock it is given", async () => {
    const { repo } = fakeEmbeddingRepository(targetRows(12));
    const { options } = pipelineOptions();
    let clock = NOW_MS;
    options.now = () => (clock += 250);

    const summary = await runEmbeddingPipeline(repo, options);

    expect(summary.elapsedMs).toBeGreaterThan(0);
  });
});

// ───── RETRIES ──────────────────────────────

describe("runEmbeddingPipeline retries", () => {
  it("waits exactly what a rate-limited batch's Retry-After asks, then repeats it", async () => {
    const { repo } = fakeEmbeddingRepository(targetRows(12));
    const { options, slept, embedBatch } = pipelineOptions();
    embedBatch.mockRejectedValueOnce(rateLimited("3"));

    const summary = await runEmbeddingPipeline(repo, options);

    expect(summary).toMatchObject({ apiCalls: 2, retries: 1, saved: 12 });
    expect(slept).toEqual([3000]);
  });

  it("reads an HTTP-date Retry-After against the run's clock", async () => {
    const { repo } = fakeEmbeddingRepository(targetRows(12));
    const { options, slept, embedBatch } = pipelineOptions();
    embedBatch.mockRejectedValueOnce(rateLimited("Sun, 20 Dec 2026 12:00:04 GMT"));

    await runEmbeddingPipeline(repo, options);

    expect(slept).toEqual([3000]);
  });

  it("stops at once when the provider's wait is past the cap, and says when it resets", async () => {
    const { repo } = fakeEmbeddingRepository(targetRows(24));
    const { options, slept, embedBatch } = pipelineOptions({ batchSize: 10 });
    embedBatch.mockRejectedValueOnce(rateLimited("90"));

    await expect(runEmbeddingPipeline(repo, options)).rejects.toThrow(
      /batch 1 of 3[\s\S]*90 seconds[\s\S]*0 of 24 rows were saved/,
    );
    expect(embedBatch).toHaveBeenCalledTimes(1);
    expect(slept).toEqual([]);
  });

  it("backs off exponentially with jitter and gives up after five retries", async () => {
    const { repo } = fakeEmbeddingRepository(targetRows(12));
    const { options, slept, embedBatch } = pipelineOptions();
    embedBatch.mockRejectedValue(unavailable());

    await expect(runEmbeddingPipeline(repo, options)).rejects.toThrow(
      new RegExp(`after ${MAX_RETRIES} retries`),
    );
    expect(embedBatch).toHaveBeenCalledTimes(MAX_RETRIES + 1);
    // Nominal 2, 4, 8, 16 and 32 seconds, each scaled by 0.75 for the fixed middle draw.
    expect(slept).toEqual([1500, 3000, 6000, 12000, 24000]);
  });

  it.each([408, 500])("retries HTTP %i the same way", async (statusCode) => {
    const { repo } = fakeEmbeddingRepository(targetRows(12));
    const { options, slept, embedBatch } = pipelineOptions();
    embedBatch.mockRejectedValueOnce(apiError({ statusCode, isRetryable: true }));

    const summary = await runEmbeddingPipeline(repo, options);

    expect(summary).toMatchObject({ apiCalls: 2, retries: 1, saved: 12 });
    expect(slept).toEqual([1500]);
  });

  it("retries a dropped connection the SDK wrapped in its own error", async () => {
    const { repo } = fakeEmbeddingRepository(targetRows(12));
    const { options, slept, embedBatch } = pipelineOptions();
    const socket = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
    embedBatch.mockRejectedValueOnce(apiError({ cause: socket, isRetryable: true }));

    const summary = await runEmbeddingPipeline(repo, options);

    expect(summary).toMatchObject({ apiCalls: 2, retries: 1, saved: 12 });
    expect(slept).toEqual([1500]);
  });

  it("retries a raw fetch failure that carries a connection code in its cause", async () => {
    const { repo } = fakeEmbeddingRepository(targetRows(12));
    const { options, embedBatch } = pipelineOptions();
    embedBatch.mockRejectedValueOnce(
      new TypeError("fetch failed", {
        cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }),
      }),
    );

    const summary = await runEmbeddingPipeline(repo, options);

    expect(summary).toMatchObject({ apiCalls: 2, retries: 1, saved: 12 });
  });

  it("keeps earlier batches saved when a later one runs out of retries", async () => {
    const { repo, saveCalls } = fakeEmbeddingRepository(targetRows(24));
    const { options, slept, embedBatch } = pipelineOptions();
    embedBatch.mockResolvedValueOnce(targetRows(12).map(() => vector(0.5)));
    embedBatch.mockImplementation(async () => {
      throw unavailable();
    });

    await expect(runEmbeddingPipeline(repo, options)).rejects.toThrow(
      /batch 2 of 2[\s\S]*12 of 24 rows were saved/,
    );
    expect(saveCalls).toHaveLength(1);
    expect(saveCalls[0]).toHaveLength(12);
    // The first batch's call, then the second batch's own call and its five retries.
    expect(embedBatch).toHaveBeenCalledTimes(MAX_RETRIES + 2);
    // One pacing wait before the second batch, then five backoffs.
    expect(slept).toEqual([1500, 1500, 3000, 6000, 12000, 24000]);
  });

  it.each([400, 401, 403, 404])("fails HTTP %i at once, with no retry and no wait", async (statusCode) => {
    const { repo, saveCalls } = fakeEmbeddingRepository(targetRows(12));
    const { options, slept, embedBatch } = pipelineOptions();
    embedBatch.mockRejectedValue(
      apiError({ message: "API key not valid.", statusCode, isRetryable: false }),
    );

    await expect(runEmbeddingPipeline(repo, options)).rejects.toThrow(
      /batch 1 of 1[\s\S]*will not be retried[\s\S]*API key not valid\./,
    );
    expect(embedBatch).toHaveBeenCalledTimes(1);
    expect(slept).toEqual([]);
    expect(saveCalls).toEqual([]);
  });

  it("does not retry an error that names no transient cause", async () => {
    const { repo } = fakeEmbeddingRepository(targetRows(12));
    const { options, slept, embedBatch } = pipelineOptions();
    embedBatch.mockRejectedValue(new Error("boom"));

    await expect(runEmbeddingPipeline(repo, options)).rejects.toThrow(/will not be retried[\s\S]*boom/);
    expect(embedBatch).toHaveBeenCalledTimes(1);
    expect(slept).toEqual([]);
  });

  it("waits the full nominal delay when the jitter draw is at its top", async () => {
    const { repo } = fakeEmbeddingRepository(targetRows(12));
    const { options, slept, embedBatch } = pipelineOptions({ random: () => 1 });
    embedBatch.mockRejectedValue(unavailable());

    await expect(runEmbeddingPipeline(repo, options)).rejects.toThrow();

    expect(slept).toEqual([
      BACKOFF_BASE_MS,
      BACKOFF_BASE_MS * 2,
      BACKOFF_BASE_MS * 4,
      BACKOFF_BASE_MS * 8,
      BACKOFF_BASE_MS * 16,
    ]);
  });
});

// ───── STORED VECTOR TEXT ──────────────────────────────

describe("parsePgVector", () => {
  it("reads the text form pgvector answers a select with", () => {
    expect(parsePgVector("[0.1, -0.25, 3]")).toEqual([0.1, -0.25, 3]);
  });

  it.each(["", "abc", "null", "[1, NaN]", "[1, Infinity]", "0.1,0.2"])(
    "returns null for %j, which is no vector",
    (text) => {
      expect(parsePgVector(text)).toBeNull();
    },
  );
});

// ───── EMBED CLI ARGUMENTS ──────────────────────────────

describe("parseEmbedArgs", () => {
  it("is an incremental live run when no flag is given", () => {
    expect(parseEmbedArgs([])).toEqual({ dryRun: false, force: false });
  });

  it("reads the two flags, alone or together, behind pnpm's end-of-options marker too", () => {
    expect(parseEmbedArgs(["--dry-run"])).toEqual({ dryRun: true, force: false });
    expect(parseEmbedArgs(["--force"])).toEqual({ dryRun: false, force: true });
    expect(parseEmbedArgs(["--", "--dry-run", "--force"])).toEqual({
      dryRun: true,
      force: true,
    });
  });

  it.each([
    { spelled: ["--batch-size=10"] },
    { spelled: ["--batch-size", "10"] },
  ])("reads a batch size written as $spelled", ({ spelled }) => {
    expect(parseEmbedArgs(spelled)).toEqual({ dryRun: false, force: false, batchSize: 10 });
  });

  it("reads a pacing delay, zero included", () => {
    expect(parseEmbedArgs(["--delay-ms=0"])).toEqual({ dryRun: false, force: false, delayMs: 0 });
    expect(parseEmbedArgs(["--force", "--delay-ms", "3000"])).toEqual({
      dryRun: false,
      force: true,
      delayMs: 3000,
    });
  });

  it.each(["9", "16", "12.5", "-1", "1e1", "abc", "", " 12", "99999999999999999999"])(
    "refuses the batch size %j before anything else happens",
    (raw) => {
      expect(() => parseEmbedArgs([`--batch-size=${raw}`])).toThrow(/integer from 10 to 15/);
    },
  );

  it.each(["-1", "1.5", "abc", ""])("refuses the delay %j", (raw) => {
    expect(() => parseEmbedArgs([`--delay-ms=${raw}`])).toThrow(/integer of 0 or more milliseconds/);
  });

  it("refuses a numeric flag that is given twice, in either spelling", () => {
    expect(() => parseEmbedArgs(["--delay-ms=10", "--delay-ms", "20"])).toThrow(/Usage: pnpm embed/);
  });

  it.each([
    [["--force=1"]],
    [["--dry-run=true"]],
    [["--live"]],
    [["--batch-size"]],
    [["--batch-size=12", "--batch-size=15"]],
    [["--dry-run", "--dry-run"]],
    [["--force", "--force"]],
    [["12"]],
  ])("refuses %j, so a mistyped flag can never become a live run", (args) => {
    expect(() => parseEmbedArgs(args)).toThrow(/Usage: pnpm embed/);
  });
});
