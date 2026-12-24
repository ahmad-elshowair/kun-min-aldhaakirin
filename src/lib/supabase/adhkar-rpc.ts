import type { z } from "zod";
import { createValidatedStaticSupabaseClient } from "@/lib/supabase/server";
import {
  dhikrV2ListSchema,
  searchAdhkarResultListSchema,
} from "@/lib/schemas/adhkar";
import type {
  IActionError,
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
