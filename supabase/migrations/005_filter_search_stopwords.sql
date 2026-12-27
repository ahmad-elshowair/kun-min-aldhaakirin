-- ============================================================================
-- Migration 005: Filter common English and Arabic stop-words in build_or_tsquery
-- ============================================================================
-- Strictly additive & idempotent. Leaves public.fetch_adhkar_by_type (v1),
-- public.search_adhkar_hybrid, the search_tsv column/index, RLS policies,
-- and grants untouched (CREATE OR REPLACE preserves existing EXECUTE grants).
-- ============================================================================

-- Because search_tsv uses the 'simple' dictionary, high-frequency filler words
-- like "and" inflate full-text ranks for long adhkar and crowd out relevant
-- semantic matches from search_adhkar_hybrid's internal rank window.
-- 'هم' is intentionally excluded from Arabic stop-words because it collides
-- with the normalized noun "anxiety/worry" used in situation tags.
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
  stopwords CONSTANT text[] := ARRAY[
    -- English (lowercase, >= 2 chars)
    'am', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by',
    'can', 'could', 'did', 'do', 'does', 'for', 'from', 'had', 'has', 'have',
    'he', 'her', 'him', 'his', 'how', 'if', 'in', 'into', 'is', 'it', 'its',
    'me', 'my', 'not', 'of', 'on', 'or', 'our', 'she', 'should', 'so', 'some',
    'that', 'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this',
    'those', 'to', 'too', 'up', 'us', 'very', 'was', 'we', 'were', 'what',
    'when', 'where', 'which', 'who', 'will', 'with', 'would', 'you', 'your',
    -- Arabic (post normalize_arabic form, >= 2 chars; excludes قبل/بعد and هم)
    'في', 'من', 'علي', 'الي', 'عن', 'مع', 'او', 'ثم', 'هل', 'ما', 'لا',
    'لم', 'لن', 'ان', 'انا', 'انت', 'هو', 'هي', 'نحن', 'هذا', 'هذه', 'ذلك',
    'تلك', 'التي', 'الذي', 'كان', 'جدا', 'عندي', 'عندما'
  ];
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
  WHERE length(tok) >= 2
    AND NOT (tok = ANY (stopwords));

  IF tokens IS NULL OR array_length(tokens, 1) IS NULL THEN
    RETURN NULL;
  END IF;

  query_str := array_to_string(tokens, ' | ');
  RETURN to_tsquery('simple', query_str);
END;
$$;
