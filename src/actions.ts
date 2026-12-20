"use server";

import {
  createStaticSupabaseClient,
  createValidatedStaticSupabaseClient,
} from "@/lib/supabase/server";
import {
  categoryNameInputSchema,
  dhikrV2ListSchema,
  searchOptionsInputSchema,
  searchQueryInputSchema,
  searchAdhkarResultListSchema,
} from "@/lib/schemas/adhkar";
import {
  TDhikr,
  type IActionError,
  type TActionResult,
  type IDhikrV2,
  type ISearchAdhkarOptions,
  type ISearchAdhkarResult,
} from "@/definitions";
import type { z } from "zod";

export const fetchAzkarByType = async (typeName: string): Promise<TDhikr[]> => {
  try {
    const supabase = createStaticSupabaseClient();

    const { data, error } = await supabase.rpc("fetch_adhkar_by_type", {
      type_name: typeName,
    });

    if (error) {
      throw new Error(error.message);
    }

    if (!data) {
      throw new Error("No data returned from the query");
    }
    return data as TDhikr[];
  } catch (error) {
    console.error(`Error fetching ${typeName} azkar:`, error);
    throw error;
  }
};

// ───── V2 ACTIONS ──────────────────────────────

async function executeValidatedRpc<T>(params: {
  operation: IActionError["operation"];
  rpcName: string;
  rpcArgs: Record<string, unknown>;
  schema: z.ZodType<T>;
  invalidResponseMessage: string;
  fallbackFailureMessage: string;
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
    const response = await clientResult.client.rpc(
      params.rpcName,
      params.rpcArgs,
    );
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

/**
 * Fetches the Adhkar of one category.
 *
 * Never throws and never logs: every failure is a typed `error` branch.
 * Guards run in a fixed order (input, configuration, database, response), so a
 * bad request is rejected before any client is created or request is sent.
 */
export const fetchAdhkarByTypeV2 = async (
  categoryName: string,
): Promise<TActionResult<IDhikrV2[]>> => {
  const parsedCategory = categoryNameInputSchema.safeParse(categoryName);
  if (!parsedCategory.success) {
    return {
      ok: false,
      error: {
        kind: "invalid_input",
        operation: "fetchAdhkarByTypeV2",
        message: "Category name must be a non-empty string",
      },
    };
  }

  return executeValidatedRpc({
    operation: "fetchAdhkarByTypeV2",
    rpcName: "fetch_adhkar_by_type_v2",
    rpcArgs: { type_name: parsedCategory.data },
    schema: dhikrV2ListSchema,
    invalidResponseMessage:
      "Unexpected response shape from fetch_adhkar_by_type_v2",
    fallbackFailureMessage: "Failed to fetch adhkar by type",
  });
};

/**
 * Searches Adhkar across Arabic and English text via `search_adhkar_hybrid`.
 *
 * Blank queries short-circuit to `{ ok: true, data: [] }` before validating
 * Supabase configuration or creating a client. Never throws and never logs
 * the query string.
 */
export const searchAdhkarHybrid = async (
  query: string,
  options?: ISearchAdhkarOptions,
): Promise<TActionResult<ISearchAdhkarResult[]>> => {
  const parsedQuery = searchQueryInputSchema.safeParse(query);
  const parsedOptions = searchOptionsInputSchema.safeParse(options);
  if (!parsedQuery.success || !parsedOptions.success) {
    return {
      ok: false,
      error: {
        kind: "invalid_input",
        operation: "searchAdhkarHybrid",
        message: "Search query or options are invalid",
      },
    };
  }

  const limit = parsedOptions.data?.limit ?? 8;
  if (parsedQuery.data.trim() === "") {
    return { ok: true, data: [] };
  }

  return executeValidatedRpc({
    operation: "searchAdhkarHybrid",
    rpcName: "search_adhkar_hybrid",
    rpcArgs: {
      query_text: parsedQuery.data,
      query_embedding: null,
      match_count: limit,
    },
    schema: searchAdhkarResultListSchema,
    invalidResponseMessage:
      "Unexpected response shape from search_adhkar_hybrid",
    fallbackFailureMessage: "Failed to search adhkar",
  });
};
