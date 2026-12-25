import type { z } from "zod";
import {
  DAILY_CATEGORY_SLUGS,
  SITUATIONAL_CATEGORY_SLUGS,
} from "@/constants/chapters";
import { createValidatedStaticSupabaseClient } from "@/lib/supabase/server";
import {
  categorySummaryListSchema,
  dhikrV2ListSchema,
  searchAdhkarResultListSchema,
} from "@/schemas/adhkar";
import type {
  IActionError,
  ICategorySummary,
  IDhikrV2,
  ISearchAdhkarResult,
  TActionResult,
} from "@/definitions";

// ───── SHARED RPC RUNNER ──────────────────────────────

export async function executeValidatedRpc<T>(params: {
  operation: IActionError["operation"];
  rpcName: string;
  rpcArgs: Record<string, unknown>;
  schema: z.ZodType<T>;
  invalidResponseMessage: string;
  fallbackFailureMessage: string;
  abortSignal?: AbortSignal;
}): Promise<TActionResult<T>> {
  const clientResult = createValidatedStaticSupabaseClient();
  if (!clientResult.ok) {
    return {
      ok: false,
      error: {
        kind: "missing_configuration",
        operation: params.operation,
        message: clientResult.message,
      },
    };
  }

  let data: unknown;
  try {
    const queryBuilder = clientResult.client.rpc(
      params.rpcName,
      params.rpcArgs,
    );
    const response =
      params.abortSignal !== undefined
        ? await queryBuilder.abortSignal(params.abortSignal)
        : await queryBuilder;
    if (response.error) {
      return {
        ok: false,
        error: {
          kind: "data_source_failure",
          operation: params.operation,
          message: response.error.message,
        },
      };
    }
    data = response.data;
  } catch (err: unknown) {
    return {
      ok: false,
      error: {
        kind: "data_source_failure",
        operation: params.operation,
        message:
          err instanceof Error ? err.message : params.fallbackFailureMessage,
      },
    };
  }

  const parsedRows = params.schema.safeParse(data);
  if (!parsedRows.success) {
    return {
      ok: false,
      error: {
        kind: "invalid_response",
        operation: params.operation,
        message: params.invalidResponseMessage,
      },
    };
  }

  return { ok: true, data: parsedRows.data };
}

// ───── V2 READ HELPERS ──────────────────────────────

export function runFetchAdhkarByTypeV2(
  categoryName: string,
  abortSignal?: AbortSignal,
): Promise<TActionResult<IDhikrV2[]>> {
  return executeValidatedRpc({
    operation: "fetchAdhkarByTypeV2",
    rpcName: "fetch_adhkar_by_type_v2",
    rpcArgs: { type_name: categoryName },
    schema: dhikrV2ListSchema,
    invalidResponseMessage:
      "Unexpected response shape from fetch_adhkar_by_type_v2",
    fallbackFailureMessage: "Failed to fetch adhkar by type",
    abortSignal,
  });
}

export interface IHybridAdhkarSearchParams {
  query: string;
  embedding: number[] | null;
  limit: number;
  abortSignal?: AbortSignal;
}

/** Server-only RPC seam; `src/actions.ts` always passes `embedding: null` so clients cannot inject vectors. */
export function runHybridAdhkarSearch(
  params: IHybridAdhkarSearchParams,
): Promise<TActionResult<ISearchAdhkarResult[]>> {
  return executeValidatedRpc({
    operation: "searchAdhkarHybrid",
    rpcName: "search_adhkar_hybrid",
    rpcArgs: {
      query_text: params.query,
      query_embedding:
        params.embedding === null ? null : JSON.stringify(params.embedding),
      match_count: params.limit,
    },
    schema: searchAdhkarResultListSchema,
    invalidResponseMessage:
      "Unexpected response shape from search_adhkar_hybrid",
    fallbackFailureMessage: "Failed to search adhkar",
    abortSignal: params.abortSignal,
  });
}

// ───── CATEGORY READ HELPER ──────────────────────────────

const DAILY_ORDER: ReadonlyMap<string, number> = new Map(
  DAILY_CATEGORY_SLUGS.map((slug, index) => [slug, index]),
);

const SITUATIONAL_ORDER: ReadonlyMap<string, number> = new Map(
  SITUATIONAL_CATEGORY_SLUGS.map((slug, index) => [slug, index]),
);

function compareCategories(a: ICategorySummary, b: ICategorySummary): number {
  if (a.is_daily_routine !== b.is_daily_routine) {
    return a.is_daily_routine ? -1 : 1;
  }

  const orderMap = a.is_daily_routine ? DAILY_ORDER : SITUATIONAL_ORDER;
  const orderA = orderMap.get(a.name) ?? Number.MAX_SAFE_INTEGER;
  const orderB = orderMap.get(b.name) ?? Number.MAX_SAFE_INTEGER;
  if (orderA !== orderB) {
    return orderA - orderB;
  }

  return a.name.localeCompare(b.name);
}

export async function runFetchCategories(
  abortSignal?: AbortSignal,
): Promise<TActionResult<ICategorySummary[]>> {
  const clientResult = createValidatedStaticSupabaseClient();
  if (!clientResult.ok) {
    return {
      ok: false,
      error: {
        kind: "missing_configuration",
        operation: "fetchCategories",
        message: clientResult.message,
      },
    };
  }

  let data: unknown;
  try {
    const queryBuilder = clientResult.client
      .from("types")
      .select("name, title_ar, title_en, is_daily_routine, adhkar_types(count)");
    const response =
      abortSignal !== undefined
        ? await queryBuilder.abortSignal(abortSignal)
        : await queryBuilder;
    if (response.error) {
      return {
        ok: false,
        error: {
          kind: "data_source_failure",
          operation: "fetchCategories",
          message: response.error.message,
        },
      };
    }
    data = response.data;
  } catch (err: unknown) {
    return {
      ok: false,
      error: {
        kind: "data_source_failure",
        operation: "fetchCategories",
        message:
          err instanceof Error ? err.message : "Failed to fetch categories",
      },
    };
  }

  const parsedRows = categorySummaryListSchema.safeParse(data);
  if (!parsedRows.success) {
    return {
      ok: false,
      error: {
        kind: "invalid_response",
        operation: "fetchCategories",
        message: "Unexpected response shape from types table",
      },
    };
  }

  return { ok: true, data: [...parsedRows.data].sort(compareCategories) };
}
