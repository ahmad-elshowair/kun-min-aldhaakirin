-- ============================================================================
-- Migration 001: v2 Hadith Citations, Hisn al-Muslim Metadata & Hybrid Search
-- ============================================================================
-- Strictly additive & backwards-compatible with v1.0.0:
--   - Does NOT modify or drop any existing columns.
--   - Does NOT touch public.fetch_adhkar_by_type (used by v1.0.0 on main).
--   - Assumes pgvector is enabled in the `extensions` schema.
-- ============================================================================

-- 1. Ensure pgvector is enabled in the `extensions` schema
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

-- 2. Arabic normalization helper (strips tashkeel/tatweel & normalizes Alef/Ya/Ta Marbuta)
CREATE OR REPLACE FUNCTION public.normalize_arabic(input_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = public
AS $$
  SELECT trim(
    regexp_replace(
      translate(
        regexp_replace(
          lower(input_text),
          '[\u064B-\u065F\u0670\u0640]',
          '',
          'g'
        ),
        'أإآٱىة',
        'اااايه'
      ),
      '\s+',
      ' ',
      'g'
    )
  );
$$;

-- Safe OR-based tsquery builder for conversational Arabic/English queries
CREATE OR REPLACE FUNCTION public.build_or_tsquery(input_text text)
RETURNS tsquery
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  cleaned text;
  tokens text[];
  query_str text;
BEGIN
  IF input_text IS NULL OR btrim(input_text) = '' THEN
    RETURN NULL;
  END IF;

  cleaned := public.normalize_arabic(input_text);
  -- Keep Arabic letters, Latin letters, digits, and whitespace only
  cleaned := regexp_replace(cleaned, '[^\u0621-\u064Aa-z0-9\s]', ' ', 'g');

  SELECT array_agg(DISTINCT tok)
  INTO tokens
  FROM unnest(regexp_split_to_array(btrim(cleaned), '\s+')) AS tok
  WHERE length(tok) >= 2;

  IF tokens IS NULL OR array_length(tokens, 1) IS NULL THEN
    RETURN NULL;
  END IF;

  query_str := array_to_string(tokens, ' | ');
  RETURN to_tsquery('simple', query_str);
END;
$$;

-- 3. Additive metadata on public.types (chapters / categories)
ALTER TABLE public.types
  ADD COLUMN IF NOT EXISTS title_ar text,
  ADD COLUMN IF NOT EXISTS title_en text,
  ADD COLUMN IF NOT EXISTS is_daily_routine boolean NOT NULL DEFAULT false;

-- Backfill the 4 existing v1 daily routine tabs safely
UPDATE public.types
SET title_ar = 'أذكار الصباح', title_en = 'Morning Adhkar', is_daily_routine = true
WHERE name = 'morning';

UPDATE public.types
SET title_ar = 'أذكار المساء', title_en = 'Evening Adhkar', is_daily_routine = true
WHERE name = 'evening';

UPDATE public.types
SET title_ar = 'أذكار الصلاة', title_en = 'Prayer Adhkar', is_daily_routine = true
WHERE name = 'prayer';

UPDATE public.types
SET title_ar = 'أذكار النوم', title_en = 'Sleeping Adhkar', is_daily_routine = true
WHERE name = 'sleeping';

CREATE UNIQUE INDEX IF NOT EXISTS types_name_unique_idx
  ON public.types (name);

CREATE UNIQUE INDEX IF NOT EXISTS adhkar_types_dhikr_type_unique_idx
  ON public.adhkar_types (dhikr_id, type_id);

-- 4. Additive Hadith citation & hybrid search columns on public.adhkar
ALTER TABLE public.adhkar
  ADD COLUMN IF NOT EXISTS bless_en text,
  ADD COLUMN IF NOT EXISTS narrator_ar text,
  ADD COLUMN IF NOT EXISTS narrator_en text,
  ADD COLUMN IF NOT EXISTS source_book_ar text,
  ADD COLUMN IF NOT EXISTS source_book_en text,
  ADD COLUMN IF NOT EXISTS hadith_number text,
  ADD COLUMN IF NOT EXISTS grade_ar text,
  ADD COLUMN IF NOT EXISTS grade_en text,
  ADD COLUMN IF NOT EXISTS source_url text,
  ADD COLUMN IF NOT EXISTS hisn_number integer,
  ADD COLUMN IF NOT EXISTS situation_tags text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS search_text text,
  ADD COLUMN IF NOT EXISTS search_tsv tsvector
    GENERATED ALWAYS AS (to_tsvector('simple', coalesce(search_text, ''))) STORED,
  ADD COLUMN IF NOT EXISTS embedding extensions.vector(768);

-- Unique index on hisn_number for idempotent Hisn al-Muslim seeding
CREATE UNIQUE INDEX IF NOT EXISTS adhkar_hisn_number_unique_idx
  ON public.adhkar (hisn_number)
  WHERE hisn_number IS NOT NULL;

-- Full-text search index (GIN)
CREATE INDEX IF NOT EXISTS adhkar_search_tsv_gin_idx
  ON public.adhkar USING gin (search_tsv);

-- Semantic vector search index (HNSW cosine distance, 768 dims for gemini-embedding-001)
CREATE INDEX IF NOT EXISTS adhkar_embedding_hnsw_idx
  ON public.adhkar USING hnsw (embedding extensions.vector_cosine_ops);

-- 5. Backfill search_text for existing rows so full-text search works immediately
UPDATE public.adhkar a
SET search_text = public.normalize_arabic(
  concat_ws(
    ' ',
    a.dhikr,
    a.translation,
    a.transliteration,
    a.bless,
    a.bless_en,
    array_to_string(a.situation_tags, ' '),
    (
      SELECT string_agg(concat_ws(' ', t.name, t.title_ar, t.title_en), ' ')
      FROM public.adhkar_types at
      JOIN public.types t ON t.id = at.type_id
      WHERE at.dhikr_id = a.id
    )
  )
)
WHERE a.search_text IS NULL;

-- 6. New v2 RPC for category pages (returns structured Hadith citations; leaves v1 RPC untouched)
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
    a.hisn_number
  FROM public.adhkar AS a
  INNER JOIN public.adhkar_types AS at ON a.id = at.dhikr_id
  INNER JOIN public.types AS t ON at.type_id = t.id
  WHERE t.name = type_name
  ORDER BY at."order" ASC;
END;
$$;

-- 7. New v2 Hybrid Search RPC (Full-Text + pgvector Cosine via Reciprocal Rank Fusion)
-- Gracefully degrades to keyword-only search if query_embedding is NULL.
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
        ORDER BY ts_rank_cd(a.search_tsv, pq.tsq) DESC
      ) AS rank_ix
    FROM public.adhkar a
    CROSS JOIN parsed_query pq
    WHERE pq.tsq IS NOT NULL
      AND a.search_tsv @@ pq.tsq
    ORDER BY rank_ix
    LIMIT LEAST(match_count * 4, 40)
  ),
  semantic AS (
    SELECT
      a.id,
      1.0 - (a.embedding <=> query_embedding)::double precision AS similarity,
      row_number() OVER (
        ORDER BY a.embedding <=> query_embedding ASC
      ) AS rank_ix
    FROM public.adhkar a
    WHERE query_embedding IS NOT NULL
      AND a.embedding IS NOT NULL
    ORDER BY rank_ix
    LIMIT LEAST(match_count * 4, 40)
  ),
  combined AS (
    SELECT
      coalesce(ft.id, sem.id) AS id,
      coalesce(full_text_weight / (rrf_k + ft.rank_ix), 0.0)
        + coalesce(semantic_weight / (rrf_k + sem.rank_ix), 0.0) AS rrf_score,
      sem.similarity AS semantic_similarity
    FROM full_text ft
    FULL OUTER JOIN semantic sem ON ft.id = sem.id
  ),
  category_agg AS (
    SELECT
      at.dhikr_id,
      array_remove(array_agg(DISTINCT t.title_ar), NULL) AS categories_ar,
      array_remove(array_agg(DISTINCT t.title_en), NULL) AS categories_en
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
  ORDER BY c.rrf_score DESC
  LIMIT LEAST(match_count, 20);
$$;

-- 8. Grant execute permissions for Supabase anon & authenticated roles
GRANT EXECUTE ON FUNCTION public.normalize_arabic(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.build_or_tsquery(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fetch_adhkar_by_type_v2(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_adhkar_hybrid(text, extensions.vector, integer, double precision, double precision, integer) TO anon, authenticated;
