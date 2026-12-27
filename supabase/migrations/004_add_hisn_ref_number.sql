-- ============================================================================
-- Migration 004: Add non-unique hisn_ref_number for twin adhkar
-- ============================================================================
-- Strictly additive & idempotent. Leaves hisn_number, its unique partial index,
-- public.fetch_adhkar_by_type (v1), RLS policies, and grants untouched.
-- ============================================================================

ALTER TABLE public.adhkar
  ADD COLUMN IF NOT EXISTS hisn_ref_number integer
    CHECK (hisn_ref_number IS NULL OR hisn_ref_number > 0);

-- Same signature and 17-column result as Migration 001.
CREATE OR REPLACE FUNCTION public.fetch_adhkar_by_type_v2(type_name text)
RETURNS TABLE (
  id uuid,
  dhikr text,
  translation text,
  transliteration text,
  bless text,
  bless_en text,
  repeat bigint,
  audio text,
  narrator_ar text,
  narrator_en text,
  source_book_ar text,
  source_book_en text,
  hadith_number text,
  grade_ar text,
  grade_en text,
  source_url text,
  hisn_number integer
)
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT
    a.id,
    a.dhikr,
    a.translation,
    a.transliteration,
    a.bless,
    a.bless_en,
    a.repeat,
    a.audio,
    a.narrator_ar,
    a.narrator_en,
    a.source_book_ar,
    a.source_book_en,
    a.hadith_number,
    a.grade_ar,
    a.grade_en,
    a.source_url,
    coalesce(a.hisn_number, a.hisn_ref_number) AS hisn_number
  FROM public.adhkar AS a
  INNER JOIN public.adhkar_types AS at ON a.id = at.dhikr_id
  INNER JOIN public.types AS t ON at.type_id = t.id
  WHERE t.name = type_name
  ORDER BY at."order" ASC;
END;
$$;

-- Same signature and 21-column result as Migration 002 (keeps deterministic ordering & clamping).
CREATE OR REPLACE FUNCTION public.search_adhkar_hybrid(
  query_text text,
  query_embedding extensions.vector(768) DEFAULT NULL,
  match_count integer DEFAULT 8,
  full_text_weight double precision DEFAULT 1.0,
  semantic_weight double precision DEFAULT 1.5,
  rrf_k integer DEFAULT 50
)
RETURNS TABLE (
  id uuid,
  dhikr text,
  translation text,
  transliteration text,
  bless text,
  bless_en text,
  repeat bigint,
  audio text,
  narrator_ar text,
  narrator_en text,
  source_book_ar text,
  source_book_en text,
  hadith_number text,
  grade_ar text,
  grade_en text,
  source_url text,
  hisn_number integer,
  categories_ar text[],
  categories_en text[],
  rrf_score double precision,
  semantic_similarity double precision
)
LANGUAGE sql
STABLE
SET search_path = public, extensions
AS $$
  WITH parsed_query AS (
    SELECT public.build_or_tsquery(query_text) AS tsq
  ),
  full_text AS (
    SELECT
      a.id,
      row_number() OVER (
        ORDER BY ts_rank_cd(a.search_tsv, pq.tsq) DESC, a.id ASC
      ) AS rank_ix
    FROM public.adhkar a
    CROSS JOIN parsed_query pq
    WHERE pq.tsq IS NOT NULL
      AND a.search_tsv @@ pq.tsq
    ORDER BY rank_ix
    LIMIT LEAST(GREATEST(1, LEAST(coalesce(match_count, 8), 20)) * 4, 40)
  ),
  semantic AS (
    SELECT
      a.id,
      1.0 - (a.embedding <=> query_embedding)::double precision AS similarity,
      row_number() OVER (
        ORDER BY a.embedding <=> query_embedding ASC, a.id ASC
      ) AS rank_ix
    FROM public.adhkar a
    WHERE query_embedding IS NOT NULL
      AND a.embedding IS NOT NULL
    ORDER BY rank_ix
    LIMIT LEAST(GREATEST(1, LEAST(coalesce(match_count, 8), 20)) * 4, 40)
  ),
  combined AS (
    SELECT
      coalesce(ft.id, sem.id) AS id,
      coalesce(full_text_weight / (GREATEST(coalesce(rrf_k, 50), 1) + ft.rank_ix), 0.0)
        + coalesce(semantic_weight / (GREATEST(coalesce(rrf_k, 50), 1) + sem.rank_ix), 0.0) AS rrf_score,
      sem.similarity AS semantic_similarity
    FROM full_text ft
    FULL OUTER JOIN semantic sem ON ft.id = sem.id
  ),
  category_agg AS (
    SELECT
      at.dhikr_id,
      array_remove(array_agg(DISTINCT t.title_ar ORDER BY t.title_ar), NULL) AS categories_ar,
      array_remove(array_agg(DISTINCT t.title_en ORDER BY t.title_en), NULL) AS categories_en
    FROM public.adhkar_types at
    JOIN public.types t ON t.id = at.type_id
    GROUP BY at.dhikr_id
  )
  SELECT
    a.id,
    a.dhikr,
    a.translation,
    a.transliteration,
    a.bless,
    a.bless_en,
    a.repeat,
    a.audio,
    a.narrator_ar,
    a.narrator_en,
    a.source_book_ar,
    a.source_book_en,
    a.hadith_number,
    a.grade_ar,
    a.grade_en,
    a.source_url,
    coalesce(a.hisn_number, a.hisn_ref_number) AS hisn_number,
    coalesce(ca.categories_ar, '{}'::text[]) AS categories_ar,
    coalesce(ca.categories_en, '{}'::text[]) AS categories_en,
    c.rrf_score,
    c.semantic_similarity
  FROM combined c
  JOIN public.adhkar a ON a.id = c.id
  LEFT JOIN category_agg ca ON ca.dhikr_id = a.id
  ORDER BY c.rrf_score DESC, a.id ASC
  LIMIT GREATEST(1, LEAST(coalesce(match_count, 8), 20));
$$;