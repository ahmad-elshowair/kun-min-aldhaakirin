import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { dhikrV2RowSchema } from "../../src/lib/schemas/adhkar";

// ───── SHARED SELECTS ──────────────────────────────

export const DHIKR_V2_COLUMNS = Object.keys(dhikrV2RowSchema.shape).join(", ");

export const CLI_AUTH_OPTIONS = {
  auth: { persistSession: false, autoRefreshToken: false },
} as const;

export const liveCategoryRowSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  title_ar: z.string().nullable(),
  title_en: z.string().nullable(),
  is_daily_routine: z.boolean(),
});

export const liveMembershipRowSchema = z.object({
  dhikr_id: z.uuid(),
  type_id: z.uuid(),
  order: z.number().int(),
});

export type TPublicTable = "adhkar" | "adhkar_types" | "types";

// ───── READS ──────────────────────────────

interface IFilterableQuery {
  is(column: string, value: unknown): this;
  not(column: string, operator: string, value: unknown): this;
}

export interface IReadOptions {
  filter?: <Query extends IFilterableQuery>(query: Query) => Query;
  order?: string;
}

// PostgREST caps responses at 1000 rows; refuse hitting the cap to avoid silent truncation.
const MAX_ROWS = 1000;

/** Reads and Zod-validates one table; throws on errors, malformed rows, or silent truncation. */
export async function readRows<S extends z.ZodType<unknown[]>>(
  client: SupabaseClient,
  table: TPublicTable,
  columns: string,
  schema: S,
  options: IReadOptions = {},
): Promise<z.output<S>> {
  let query = client.from(table).select(columns).limit(MAX_ROWS);
  if (options.filter) query = options.filter(query);
  if (options.order) query = query.order(options.order);

  const { data, error } = await query;
  if (error) {
    throw new Error(`Could not read public.${table}: ${error.message}`);
  }

  const rows = schema.parse(data);
  if (rows.length >= MAX_ROWS) {
    throw new Error(
      `public.${table} returned ${rows.length} rows; the result may be truncated`,
    );
  }
  return rows;
}
