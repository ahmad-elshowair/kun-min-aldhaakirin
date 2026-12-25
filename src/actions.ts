"use server";

import { createStaticSupabaseClient } from "@/lib/supabase/server";
import {
  runFetchAdhkarByTypeV2,
  runFetchCategories,
  runHybridAdhkarSearch,
} from "@/lib/supabase/adhkar-rpc";
import {
  categoryNameInputSchema,
  searchOptionsInputSchema,
  searchQueryInputSchema,
} from "@/schemas/adhkar";
import {
  TDhikr,
  type ICategorySummary,
  type TActionResult,
  type IDhikrV2,
  type ISearchAdhkarOptions,
  type ISearchAdhkarResult,
} from "@/definitions";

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

  return runFetchAdhkarByTypeV2(parsedCategory.data);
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

  return runHybridAdhkarSearch({
    query: parsedQuery.data,
    embedding: null,
    limit,
  });
};

/**
 * Fetches all Category summaries with embedded Adhkar counts.
 *
 * Uses the cookie-free static client so App Router routes stay statically
 * cacheable. Never throws and never logs.
 */
export const fetchCategories = async (): Promise<
  TActionResult<ICategorySummary[]>
> => {
  return runFetchCategories();
};
