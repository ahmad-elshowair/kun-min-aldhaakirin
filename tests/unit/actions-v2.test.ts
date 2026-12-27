import {
  fetchAdhkarByTypeV2,
  fetchAzkarByType,
  fetchCategories,
  searchAdhkarHybrid,
} from "@/actions";
import type {
  ICategorySummary,
  IDhikrV2,
  ISearchAdhkarResult,
} from "@/definitions";
import type { Mock } from "vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ───── FAKE SUPABASE CLIENT ──────────────────────────────

type TRpcResponse = { data: unknown; error: { message: string } | null };
type TFakeRpc = (
  fn: string,
  args: Record<string, unknown>,
) => Promise<TRpcResponse>;
type TFakeSelectResult = Promise<TRpcResponse> & {
  abortSignal: (signal: AbortSignal) => Promise<TRpcResponse>;
};
type TFakeSelect = (columns: string) => TFakeSelectResult;
type TFakeFrom = (table: string) => { select: Mock<TFakeSelect> };
type TFakeClient = { rpc: Mock<TFakeRpc>; from: Mock<TFakeFrom> };
type TCreateServerClient = (...args: unknown[]) => TFakeClient;

const mocks = vi.hoisted(() => {
  const rpc = vi.fn<TFakeRpc>();
  const select = vi.fn<TFakeSelect>();
  const from = vi.fn<TFakeFrom>();
  const createServerClient = vi.fn<TCreateServerClient>();
  return { rpc, select, from, createServerClient };
});

vi.mock("@supabase/ssr", () => ({
  createServerClient: mocks.createServerClient,
}));

// ───── FIXTURES AND HELPERS ──────────────────────────────

const SUPABASE_URL = "https://example.supabase.co";
const SUPABASE_ANON_KEY = "test-anon-key";

/** One Adhkar of the current corpus: Virtue, Citation and Hisn number still empty. */
const DHIKR_ROW: IDhikrV2 = {
  id: "0f3e8b2c-5c1d-4e7a-9b60-2d4c6a8e1f03",
  dhikr: "أَصْبَحْنَا وَأَصْبَحَ الْمُلْكُ لِلَّهِ",
  translation: "We have entered the morning and the dominion belongs to Allah",
  transliteration: "Asbahna wa asbahal-mulku lillah",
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
  hisn_number: null,
};

const DHIKR_V2_FIELDS = [
  "audio",
  "bless",
  "bless_en",
  "dhikr",
  "grade_ar",
  "grade_en",
  "hadith_number",
  "hisn_number",
  "id",
  "narrator_ar",
  "narrator_en",
  "repeat",
  "source_book_ar",
  "source_book_en",
  "source_url",
  "translation",
  "transliteration",
];

const SEARCH_RESULT_ROW: ISearchAdhkarResult = {
  ...DHIKR_ROW,
  categories_ar: ["أذكار الصباح"],
  categories_en: ["Morning Adhkar"],
  rrf_score: 0.032786885,
  semantic_similarity: null,
};

const SEARCH_RESULT_FIELDS = [
  ...DHIKR_V2_FIELDS,
  "categories_ar",
  "categories_en",
  "rrf_score",
  "semantic_similarity",
].sort();

/**
 * Calls an action with arguments whose runtime type breaks the declared
 * parameter type, the way a forged `"use server"` request arrives. The result
 * keeps its real type, so no cast is needed at the call site.
 */
function callWithRuntimeArgs<TArgs extends unknown[], TResult>(
  action: (...args: TArgs) => Promise<TResult>,
  args: unknown[],
): Promise<TResult> {
  return Reflect.apply(action, undefined, args);
}

/** A copy of `row` with one field removed, to imitate a broken response. */
function withoutField(row: object, field: string): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).filter(([key]) => key !== field),
  );
}

function makeSelectResult(response: TRpcResponse): TFakeSelectResult {
  const promise = Promise.resolve(response);
  return Object.assign(promise, {
    abortSignal: vi.fn(() => promise),
  });
}

beforeEach(() => {
  mocks.rpc.mockReset();
  mocks.select.mockReset();
  mocks.from.mockReset();
  mocks.from.mockImplementation(() => ({ select: mocks.select }));
  mocks.createServerClient.mockReset();
  mocks.createServerClient.mockImplementation(() => ({
    rpc: mocks.rpc,
    from: mocks.from,
  }));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", SUPABASE_ANON_KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

// ───── fetchAdhkarByTypeV2 ──────────────────────────────

describe("fetchAdhkarByTypeV2", () => {
  describe("success", () => {
    it('returns the Adhkar of a Category with all 17 v2 fields ("morning")', async () => {
      mocks.rpc.mockResolvedValue({ data: [DHIKR_ROW], error: null });

      const result = await fetchAdhkarByTypeV2("morning");

      expect(mocks.rpc.mock.calls).toStrictEqual([
        ["fetch_adhkar_by_type_v2", { type_name: "morning" }],
      ]);
      expect(result.ok).toBe(true);
      if (!result.ok) {
        return;
      }
      expect(result.data).toHaveLength(1);
      const [row] = result.data;
      expect(Object.keys(row).sort()).toStrictEqual(DHIKR_V2_FIELDS);
      expect(row).toStrictEqual(DHIKR_ROW);
      // Empty Virtue and Citation fields arrive as explicit null, never dropped or undefined.
      expect(row).toMatchObject({
        bless: null,
        bless_en: null,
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
    });

    it('trims the Category name before the lookup (" sleeping " becomes "sleeping")', async () => {
      mocks.rpc.mockResolvedValue({ data: [], error: null });

      const result = await fetchAdhkarByTypeV2(" sleeping ");

      expect(mocks.rpc.mock.calls).toStrictEqual([
        ["fetch_adhkar_by_type_v2", { type_name: "sleeping" }],
      ]);
      expect(result).toStrictEqual({ ok: true, data: [] });
    });

    it('returns an empty list for a non-empty unknown Category name ("travel")', async () => {
      mocks.rpc.mockResolvedValue({ data: [], error: null });

      const result = await fetchAdhkarByTypeV2("travel");

      expect(result).toStrictEqual({ ok: true, data: [] });
    });
  });

  describe("invalid_input", () => {
    it.each([
      ["an empty string", ""],
      ["whitespace only", "   "],
    ])("rejects %s before a Supabase client is created", async (_case, categoryName) => {
      const result = await fetchAdhkarByTypeV2(categoryName);

      expect(result).toStrictEqual({
        ok: false,
        error: {
          kind: "invalid_input",
          operation: "fetchAdhkarByTypeV2",
          message: "Category name must be a non-empty string",
        },
      });
      expect(mocks.createServerClient).not.toHaveBeenCalled();
      expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it.each([
      ["a number", 123],
      ["null", null],
      ["an object", { name: "morning" }],
    ])("rejects %s sent at runtime before a Supabase client is created", async (_case, categoryName) => {
      const result = await callWithRuntimeArgs(fetchAdhkarByTypeV2, [
        categoryName,
      ]);

      expect(result).toStrictEqual({
        ok: false,
        error: {
          kind: "invalid_input",
          operation: "fetchAdhkarByTypeV2",
          message: "Category name must be a non-empty string",
        },
      });
      expect(mocks.createServerClient).not.toHaveBeenCalled();
      expect(mocks.rpc).not.toHaveBeenCalled();
    });
  });

  describe("missing_configuration", () => {
    it.each([
      ["the Supabase URL is missing", undefined, SUPABASE_ANON_KEY],
      ['the Supabase URL is "undefined"', "undefined", SUPABASE_ANON_KEY],
      ["the Supabase URL is not a URL", "example.supabase.co", SUPABASE_ANON_KEY],
      ["the anon key is missing", SUPABASE_URL, undefined],
      ['the anon key is "null"', SUPABASE_URL, "null"],
    ])(
      "fails before a Supabase client is created when %s",
      async (_case, url, anonKey) => {
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", anonKey);

        const result = await fetchAdhkarByTypeV2("morning");

        expect(result).toStrictEqual({
          ok: false,
          error: {
            kind: "missing_configuration",
            operation: "fetchAdhkarByTypeV2",
            message: "Supabase URL or anon key is missing or malformed",
          },
        });
        expect(mocks.createServerClient).not.toHaveBeenCalled();
        expect(mocks.rpc).not.toHaveBeenCalled();
      },
    );
  });

  describe("invalid_response", () => {
    it.each([
      ["a row without id", [withoutField(DHIKR_ROW, "id")]],
      ["a row without narrator_ar", [withoutField(DHIKR_ROW, "narrator_ar")]],
      ['a row whose repeat is "3"', [{ ...DHIKR_ROW, repeat: "3" }]],
      ["null data", null],
    ])("rejects %s from fetch_adhkar_by_type_v2", async (_case, data) => {
      mocks.rpc.mockResolvedValue({ data, error: null });

      const result = await fetchAdhkarByTypeV2("morning");

      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(result).toStrictEqual({
        ok: false,
        error: {
          kind: "invalid_response",
          operation: "fetchAdhkarByTypeV2",
          message: "Unexpected response shape from fetch_adhkar_by_type_v2",
        },
      });
    });
  });

  describe("data_source_failure", () => {
    it("returns data_source_failure with zero retries when Supabase returns an error object", async () => {
      mocks.rpc.mockResolvedValue({
        data: null,
        error: { message: "connection refused" },
      });

      const result = await fetchAdhkarByTypeV2("morning");

      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(result).toStrictEqual({
        ok: false,
        error: {
          kind: "data_source_failure",
          operation: "fetchAdhkarByTypeV2",
          message: "connection refused",
        },
      });
    });

    it("returns data_source_failure with zero retries when the RPC call rejects", async () => {
      mocks.rpc.mockRejectedValue(new Error("network timeout"));

      const result = await fetchAdhkarByTypeV2("morning");

      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(result).toStrictEqual({
        ok: false,
        error: {
          kind: "data_source_failure",
          operation: "fetchAdhkarByTypeV2",
          message: "network timeout",
        },
      });
    });
  });
});

// ───── searchAdhkarHybrid ──────────────────────────────

describe("searchAdhkarHybrid", () => {
  describe("success", () => {
    it.each([
      ["Arabic query", "الصباح"],
      ["English query", "morning"],
      ["mixed Arabic and English query", "أذكار morning"],
    ])(
      "returns 21-field search results with default limit 8 for %s",
      async (_case, query) => {
        mocks.rpc.mockResolvedValue({ data: [SEARCH_RESULT_ROW], error: null });

        const result = await searchAdhkarHybrid(query);

        expect(mocks.rpc.mock.calls).toStrictEqual([
          [
            "search_adhkar_hybrid",
            {
              query_text: query,
              query_embedding: null,
              match_count: 8,
            },
          ],
        ]);
        expect(result.ok).toBe(true);
        if (!result.ok) {
          return;
        }
        expect(result.data).toHaveLength(1);
        const [row] = result.data;
        expect(Object.keys(row).sort()).toStrictEqual(SEARCH_RESULT_FIELDS);
        expect(row).toStrictEqual(SEARCH_RESULT_ROW);
        expect(row).toMatchObject({
          bless: null,
          bless_en: null,
          semantic_similarity: null,
        });
      },
    );

    it("passes explicit limit option as match_count", async () => {
      mocks.rpc.mockResolvedValue({ data: [SEARCH_RESULT_ROW], error: null });

      const result = await searchAdhkarHybrid("morning", { limit: 5 });

      expect(mocks.rpc.mock.calls).toStrictEqual([
        [
          "search_adhkar_hybrid",
          {
            query_text: "morning",
            query_embedding: null,
            match_count: 5,
          },
        ],
      ]);
      expect(result).toStrictEqual({ ok: true, data: [SEARCH_RESULT_ROW] });
    });

    it("accepts a query of exactly 500 characters", async () => {
      const maxQuery = "a".repeat(500);
      mocks.rpc.mockResolvedValue({ data: [], error: null });

      const result = await searchAdhkarHybrid(maxQuery);

      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(result).toStrictEqual({ ok: true, data: [] });
    });
  });

  describe("empty result", () => {
    it.each([
      ["an empty string", ""],
      ["whitespace only", "   "],
    ])(
      "short-circuits %s before creating a Supabase client",
      async (_case, query) => {
        const result = await searchAdhkarHybrid(query);

        expect(result).toStrictEqual({ ok: true, data: [] });
        expect(mocks.createServerClient).not.toHaveBeenCalled();
        expect(mocks.rpc).not.toHaveBeenCalled();
      },
    );

    it.each([
      ["diacritics-only query", "َُِّْ"],
      ["Arabic single-char tokens", "أ ب"],
      ["English single-char tokens", "a b"],
      ["punctuation-only query", "!!!"],
      ["unmatched query", "nonexistent-dhikr-xyz"],
    ])("calls RPC and returns empty list for %s", async (_case, query) => {
      mocks.rpc.mockResolvedValue({ data: [], error: null });

      const result = await searchAdhkarHybrid(query);

      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(result).toStrictEqual({ ok: true, data: [] });
    });
  });

  describe("invalid_input", () => {
    it("rejects a query longer than 500 characters before creating a client", async () => {
      const tooLongQuery = "a".repeat(501);

      const result = await searchAdhkarHybrid(tooLongQuery);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.kind).toBe("invalid_input");
        expect(result.error.operation).toBe("searchAdhkarHybrid");
      }
      expect(mocks.createServerClient).not.toHaveBeenCalled();
      expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it.each([0, 21, -1, 3.5, Number.NaN])(
      "rejects invalid limit %s before creating a client",
      async (limit) => {
        const result = await searchAdhkarHybrid("morning", { limit });

        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error.kind).toBe("invalid_input");
          expect(result.error.operation).toBe("searchAdhkarHybrid");
        }
        expect(mocks.createServerClient).not.toHaveBeenCalled();
        expect(mocks.rpc).not.toHaveBeenCalled();
      },
    );

    it("rejects extra option keys sent at runtime before creating a client", async () => {
      const result = await callWithRuntimeArgs(searchAdhkarHybrid, [
        "morning",
        { limit: 5, extra: true },
      ]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.kind).toBe("invalid_input");
        expect(result.error.operation).toBe("searchAdhkarHybrid");
      }
      expect(mocks.createServerClient).not.toHaveBeenCalled();
      expect(mocks.rpc).not.toHaveBeenCalled();
    });

    it("rejects non-string query sent at runtime before creating a client", async () => {
      const result = await callWithRuntimeArgs(searchAdhkarHybrid, [123]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.kind).toBe("invalid_input");
        expect(result.error.operation).toBe("searchAdhkarHybrid");
      }
      expect(mocks.createServerClient).not.toHaveBeenCalled();
      expect(mocks.rpc).not.toHaveBeenCalled();
    });
  });

  describe("missing_configuration", () => {
    it.each([
      ["the Supabase URL is missing", undefined, SUPABASE_ANON_KEY],
      ['the Supabase URL is "undefined"', "undefined", SUPABASE_ANON_KEY],
      ["the Supabase URL is not a URL", "example.supabase.co", SUPABASE_ANON_KEY],
      ["the anon key is missing", SUPABASE_URL, undefined],
    ])(
      "fails before creating a Supabase client when %s",
      async (_case, url, anonKey) => {
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", anonKey);

        const result = await searchAdhkarHybrid("morning");

        expect(result).toStrictEqual({
          ok: false,
          error: {
            kind: "missing_configuration",
            operation: "searchAdhkarHybrid",
            message: "Supabase URL or anon key is missing or malformed",
          },
        });
        expect(mocks.createServerClient).not.toHaveBeenCalled();
        expect(mocks.rpc).not.toHaveBeenCalled();
      },
    );
  });

  describe("invalid_response", () => {
    it.each([
      ["a row without categories_ar", [withoutField(SEARCH_RESULT_ROW, "categories_ar")]],
      ["a row without rrf_score", [withoutField(SEARCH_RESULT_ROW, "rrf_score")]],
      [
        'a row whose semantic_similarity is "0.5"',
        [{ ...SEARCH_RESULT_ROW, semantic_similarity: "0.5" }],
      ],
      ["null data", null],
    ])("rejects %s from search_adhkar_hybrid", async (_case, data) => {
      mocks.rpc.mockResolvedValue({ data, error: null });

      const result = await searchAdhkarHybrid("morning");

      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(result).toStrictEqual({
        ok: false,
        error: {
          kind: "invalid_response",
          operation: "searchAdhkarHybrid",
          message: "Unexpected response shape from search_adhkar_hybrid",
        },
      });
    });
  });

  describe("data_source_failure", () => {
    it("returns data_source_failure with zero retries when Supabase returns an error object", async () => {
      mocks.rpc.mockResolvedValue({
        data: null,
        error: { message: "statement timeout" },
      });

      const result = await searchAdhkarHybrid("morning");

      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(result).toStrictEqual({
        ok: false,
        error: {
          kind: "data_source_failure",
          operation: "searchAdhkarHybrid",
          message: "statement timeout",
        },
      });
    });

    it("returns data_source_failure with zero retries when the RPC call rejects", async () => {
      mocks.rpc.mockRejectedValue(new Error("socket hang up"));

      const result = await searchAdhkarHybrid("morning");

      expect(mocks.rpc).toHaveBeenCalledTimes(1);
      expect(result).toStrictEqual({
        ok: false,
        error: {
          kind: "data_source_failure",
          operation: "searchAdhkarHybrid",
          message: "socket hang up",
        },
      });
    });
  });
});

// ───── PRIVACY & V1 REGRESSION ──────────────────────────────

describe("privacy and v1 regression", () => {
  it("never logs categoryName or query across success and all 4 error paths", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const categorySentinel = "private-category-sentinel";
      const querySentinel = "private-query-sentinel";

      // 1. success
      mocks.rpc.mockResolvedValueOnce({ data: [DHIKR_ROW], error: null });
      await fetchAdhkarByTypeV2(categorySentinel);
      mocks.rpc.mockResolvedValueOnce({
        data: [SEARCH_RESULT_ROW],
        error: null,
      });
      await searchAdhkarHybrid(querySentinel);

      // 2. invalid_input
      await fetchAdhkarByTypeV2("   ");
      await searchAdhkarHybrid(querySentinel.padEnd(501, "x"));

      // 3. missing_configuration
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
      await fetchAdhkarByTypeV2(categorySentinel);
      await searchAdhkarHybrid(querySentinel);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);

      // 4. data_source_failure
      mocks.rpc.mockResolvedValueOnce({
        data: null,
        error: { message: "db error" },
      });
      await fetchAdhkarByTypeV2(categorySentinel);
      mocks.rpc.mockRejectedValueOnce(new Error("network error"));
      await searchAdhkarHybrid(querySentinel);

      // 5. invalid_response
      mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
      await fetchAdhkarByTypeV2(categorySentinel);
      mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
      await searchAdhkarHybrid(querySentinel);

      for (const spy of [logSpy, infoSpy, warnSpy, errorSpy]) {
        expect(spy).not.toHaveBeenCalled();
      }
    } finally {
      logSpy.mockRestore();
      infoSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it("keeps v1 fetchAzkarByType working unchanged when v2 fails missing_configuration", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", undefined);

    const v2Result = await searchAdhkarHybrid("morning");
    expect(v2Result.ok).toBe(false);
    if (!v2Result.ok) {
      expect(v2Result.error.kind).toBe("missing_configuration");
    }

    const v1Row = {
      id: DHIKR_ROW.id,
      dhikr: DHIKR_ROW.dhikr,
      translation: DHIKR_ROW.translation ?? undefined,
      transliteration: DHIKR_ROW.transliteration ?? undefined,
      bless: DHIKR_ROW.bless ?? undefined,
      repeat: DHIKR_ROW.repeat,
      audio: DHIKR_ROW.audio ?? undefined,
    };
    mocks.rpc.mockResolvedValueOnce({ data: [v1Row], error: null });

    const v1Result = await fetchAzkarByType("morning");

    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith("fetch_adhkar_by_type", {
      type_name: "morning",
    });
    expect(v1Result).toStrictEqual([v1Row]);
  });
});

// ───── fetchCategories ──────────────────────────────

describe("fetchCategories", () => {
  const RAW_CATEGORIES = [
    {
      name: "travel",
      title_ar: "أذكار السفر",
      title_en: "Travel",
      is_daily_routine: false,
      adhkar_types: [{ count: 5 }],
    },
    {
      name: "sleeping",
      title_ar: "أذكار النوم",
      title_en: "Sleeping Adhkar",
      is_daily_routine: true,
      adhkar_types: [{ count: 11 }],
    },
    {
      name: "morning",
      title_ar: "أذكار الصباح",
      title_en: "Morning Adhkar",
      is_daily_routine: true,
      adhkar_types: [{ count: 29 }],
    },
    {
      name: "custom_extra",
      title_ar: "إضافي",
      title_en: "Extra",
      is_daily_routine: false,
    },
    {
      name: "anxiety",
      title_ar: "أذكار الهم والحزن",
      title_en: "Anxiety & Distress",
      is_daily_routine: false,
      adhkar_types: [{ count: 4 }],
    },
    {
      name: "evening",
      title_ar: "أذكار المساء",
      title_en: "Evening Adhkar",
      is_daily_routine: true,
      adhkar_types: [{ count: 28 }],
    },
    {
      name: "prayer",
      title_ar: "أذكار الصلاة",
      title_en: "Prayer Adhkar",
      is_daily_routine: true,
      adhkar_types: [{ count: 12 }],
    },
  ];

  it("flattens embedded adhkar_types counts and sorts Daily then Situational canonically", async () => {
    mocks.select.mockReturnValue(
      makeSelectResult({ data: RAW_CATEGORIES, error: null }),
    );

    const result = await fetchCategories();

    expect(mocks.from).toHaveBeenCalledWith("types");
    expect(mocks.select).toHaveBeenCalledWith(
      "name, title_ar, title_en, is_daily_routine, adhkar_types(count)",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    const expected: ICategorySummary[] = [
      {
        name: "morning",
        title_ar: "أذكار الصباح",
        title_en: "Morning Adhkar",
        is_daily_routine: true,
        dhikr_count: 29,
      },
      {
        name: "evening",
        title_ar: "أذكار المساء",
        title_en: "Evening Adhkar",
        is_daily_routine: true,
        dhikr_count: 28,
      },
      {
        name: "prayer",
        title_ar: "أذكار الصلاة",
        title_en: "Prayer Adhkar",
        is_daily_routine: true,
        dhikr_count: 12,
      },
      {
        name: "sleeping",
        title_ar: "أذكار النوم",
        title_en: "Sleeping Adhkar",
        is_daily_routine: true,
        dhikr_count: 11,
      },
      {
        name: "anxiety",
        title_ar: "أذكار الهم والحزن",
        title_en: "Anxiety & Distress",
        is_daily_routine: false,
        dhikr_count: 4,
      },
      {
        name: "travel",
        title_ar: "أذكار السفر",
        title_en: "Travel",
        is_daily_routine: false,
        dhikr_count: 5,
      },
      {
        name: "custom_extra",
        title_ar: "إضافي",
        title_en: "Extra",
        is_daily_routine: false,
        dhikr_count: 0,
      },
    ];
    expect(result.data).toStrictEqual(expected);
  });

  it("returns ok with empty array when Supabase returns []", async () => {
    mocks.select.mockReturnValue(makeSelectResult({ data: [], error: null }));

    const result = await fetchCategories();

    expect(result).toStrictEqual({ ok: true, data: [] });
  });

  it("returns missing_configuration before creating a client", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);

    const result = await fetchCategories();

    expect(result).toStrictEqual({
      ok: false,
      error: {
        kind: "missing_configuration",
        operation: "fetchCategories",
        message: "Supabase URL or anon key is missing or malformed",
      },
    });
    expect(mocks.createServerClient).not.toHaveBeenCalled();
  });

  it("returns invalid_response when rows fail schema validation", async () => {
    mocks.select.mockReturnValue(
      makeSelectResult({
        data: [{ name: "morning", title_ar: "الصباح" }],
        error: null,
      }),
    );

    const result = await fetchCategories();

    expect(result).toStrictEqual({
      ok: false,
      error: {
        kind: "invalid_response",
        operation: "fetchCategories",
        message: "Unexpected response shape from types table",
      },
    });
  });

  it("returns data_source_failure when Supabase returns an error", async () => {
    mocks.select.mockReturnValue(
      makeSelectResult({
        data: null,
        error: { message: "permission denied" },
      }),
    );

    const result = await fetchCategories();

    expect(result).toStrictEqual({
      ok: false,
      error: {
        kind: "data_source_failure",
        operation: "fetchCategories",
        message: "permission denied",
      },
    });
  });

  it("returns data_source_failure when query throws", async () => {
    mocks.select.mockImplementation(() => {
      throw new Error("socket closed");
    });

    const result = await fetchCategories();

    expect(result).toStrictEqual({
      ok: false,
      error: {
        kind: "data_source_failure",
        operation: "fetchCategories",
        message: "socket closed",
      },
    });
  });
});
