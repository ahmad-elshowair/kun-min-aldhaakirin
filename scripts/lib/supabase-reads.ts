import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { dhikrV2RowSchema } from "../../src/lib/schemas/adhkar";

// ───── SHARED SELECTS ──────────────────────────────

/** The v2 Dhikr columns in the row contract's own order: the select list every CLI reads `adhkar` with. */
export const DHIKR_V2_COLUMNS = Object.keys(dhikrV2RowSchema.shape).join(", ");

/** A CLI holds no session: it authenticates with one key per request and never stores a token. */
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

/** What a filter needs of a select: narrow it by a column condition and hand it back. */
interface IFilterableQuery {
  is(column: string, value: unknown): this;
  not(column: string, operator: string, value: unknown): this;
}

export interface IReadOptions {
  /** Narrows the rows read, for example to those missing a vector. The cap applies after it. */
  filter?: <Query extends IFilterableQuery>(query: Query) => Query;
  /** A column name to order by, so a read is reproducible between runs. */
  order?: string;
}

// Supabase caps one response at 1000 rows. A result at the cap may be a silent
// truncation, so it is refused instead of being planned against or verified.
const MAX_ROWS = 1000;

/**
 * Reads rows of one table and validates every one of them at the boundary. A
 * database error, a malformed row, or a result at the row cap throws: nothing
 * downstream ever works from a partial or unvalidated read.
 */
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
