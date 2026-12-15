-- ============================================================================
-- Migration 002: v2 read-only RLS & deterministic hybrid search
-- ============================================================================
-- Strictly additive, idempotent (safe to re-run) and backwards-compatible
-- with v1.0.0. Apply in the Supabase SQL Editor only after the owner's
-- explicit approval (SPEC-002 FR-007, FR-012), and only after recording the
-- baseline run of supabase/verify_v2_migration.sql. Re-run that script after
-- this migration: every row must then report passed = true.
--   - Replaces public.search_adhkar_hybrid with the same name, parameter
--     names, defaults and 21-column result, so the EXECUTE grants from
--     Migration 001 are preserved.
--   - Leaves public.fetch_adhkar_by_type and every existing column untouched.
-- ============================================================================

-- ───── DETERMINISTIC SEARCH (FR-018) ──────────────────────────────
-- a.id ASC tie-breakers make tied ranks stable in both rank windows and in
-- the final ordering. match_count and rrf_k are clamped because direct RPC
-- callers can send any integer: a negative LIMIT raises 2201W and a negative
-- rrf_k raises 22012 (division by zero).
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
    a.hisn_number,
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

-- ───── PUBLIC READ-ONLY RLS (FR-009, FR-010) ──────────────────────
-- Policies are created before row level security is enabled, so anon never
-- meets a default-deny window: production v1.0.0 reads through
-- public.fetch_adhkar_by_type (SECURITY INVOKER) keep returning rows between
-- statements, even if this file is run statement by statement.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'adhkar' AND policyname = 'allow_public_read_adhkar'
  ) THEN
    CREATE POLICY allow_public_read_adhkar ON public.adhkar
      FOR SELECT TO anon, authenticated USING (true);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'types' AND policyname = 'allow_public_read_types'
  ) THEN
    CREATE POLICY allow_public_read_types ON public.types
      FOR SELECT TO anon, authenticated USING (true);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'adhkar_types' AND policyname = 'allow_public_read_adhkar_types'
  ) THEN
    CREATE POLICY allow_public_read_adhkar_types ON public.adhkar_types
      FOR SELECT TO anon, authenticated USING (true);
  END IF;
END $$;

ALTER TABLE public.adhkar ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.adhkar_types ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON TABLE public.adhkar, public.types, public.adhkar_types TO anon, authenticated;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.adhkar, public.types, public.adhkar_types
  FROM PUBLIC, anon, authenticated;
