import { z } from "zod";
import type {
  IDhikrV2,
  ISearchAdhkarOptions,
  ISearchAdhkarResult,
} from "@/definitions";

// ───── INPUT SCHEMAS ──────────────────────────────

export const categoryNameInputSchema = z.string().trim().min(1);

export const searchQueryInputSchema = z.string().max(500);

export const searchOptionsInputSchema = z
  .object({
    limit: z.number().int().min(1).max(20).optional(),
  })
  .strict()
  .optional() satisfies z.ZodType<ISearchAdhkarOptions | undefined>;

// ───── RPC RESPONSE SCHEMAS ──────────────────────────────

export const dhikrV2RowSchema = z.object({
  id: z.uuid(),
  dhikr: z.string().min(1),
  translation: z.string().nullable(),
  transliteration: z.string().nullable(),
  bless: z.string().nullable(),
  bless_en: z.string().nullable(),
  repeat: z.number().int(),
  audio: z.string().nullable(),
  narrator_ar: z.string().nullable(),
  narrator_en: z.string().nullable(),
  source_book_ar: z.string().nullable(),
  source_book_en: z.string().nullable(),
  hadith_number: z.string().nullable(),
  grade_ar: z.string().nullable(),
  grade_en: z.string().nullable(),
  source_url: z.string().nullable(),
  hisn_number: z.number().int().nullable(),
}) satisfies z.ZodType<IDhikrV2>;

export const dhikrV2ListSchema = z.array(dhikrV2RowSchema);

export const searchAdhkarResultRowSchema = dhikrV2RowSchema.extend({
  categories_ar: z.array(z.string()),
  categories_en: z.array(z.string()),
  rrf_score: z.number().finite(),
  semantic_similarity: z.number().finite().nullable(),
}) satisfies z.ZodType<ISearchAdhkarResult>;

export const searchAdhkarResultListSchema = z.array(
  searchAdhkarResultRowSchema,
);
