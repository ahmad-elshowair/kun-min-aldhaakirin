-- ============================================================================
-- SPEC-002 verification: Migration 001 inventory, v1/v2 parity, public
-- read-only RLS and deterministic search
-- ============================================================================
-- Run as-is in the Supabase SQL Editor as the owner role. It reports every
-- check in one result table (the final SELECT), needs no editing and no key.
-- Run it before and after migration 002
-- (supabase/migrations/002_v2_rls_and_deterministic_search.sql): before it,
-- the rows in category "rls" and "role" may fail; after it, every row must
-- report passed = true.
--
-- Safe on a database that is still writable: every statement executed as
-- anon/authenticated runs inside a subtransaction that always ends in a forced
-- rollback (SQLSTATE SP002), so even an open write path mutates 0 rows. The
-- pg_temp function lives for the editor session only; nothing persists.
-- ============================================================================

CREATE OR REPLACE FUNCTION pg_temp.verify_spec_002()
RETURNS TABLE (check_id text, category text, passed boolean, detail text)
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tables      text[] := ARRAY['adhkar', 'types', 'adhkar_types'];
  v_roles       text[] := ARRAY['anon', 'authenticated'];
  v_cats        text[] := ARRAY['morning', 'evening', 'prayer', 'sleeping'];
  v_verbs       text[] := ARRAY['INSERT', 'UPDATE', 'DELETE'];
  -- Column list for WITH ORDINALITY over the 21-column search RPC.
  v_search_cols text := 'id, dhikr, translation, transliteration, bless, bless_en, repeat, audio, narrator_ar, narrator_en, source_book_ar, source_book_en, hadith_number, grade_ar, grade_en, source_url, hisn_number, categories_ar, categories_en, rrf_score, semantic_similarity, ord';
  v_ids_sql     text := 'SELECT array_agg(t.id::text ORDER BY t.ord) FROM public.search_adhkar_hybrid($1, NULL, $2) WITH ORDINALITY AS t(%s)';
  -- Row counts a role must see: the 3 tables, v1 and v2 fetch over the four
  -- categories, both helper functions and one keyword search.
  v_counts_sql  text := $c$
    SELECT ARRAY[
      (SELECT count(*) FROM public.adhkar),
      (SELECT count(*) FROM public.types),
      (SELECT count(*) FROM public.adhkar_types),
      (SELECT count(*) FROM public.types t
         CROSS JOIN LATERAL public.fetch_adhkar_by_type(t.name) f
        WHERE t.name = ANY (ARRAY['morning', 'evening', 'prayer', 'sleeping'])),
      (SELECT count(*) FROM public.types t
         CROSS JOIN LATERAL public.fetch_adhkar_by_type_v2(t.name) f
        WHERE t.name = ANY (ARRAY['morning', 'evening', 'prayer', 'sleeping'])),
      CASE WHEN public.normalize_arabic('الصباح') = 'الصباح' THEN 1 ELSE 0 END,
      CASE WHEN public.build_or_tsquery('الصباح') IS NOT NULL THEN 1 ELSE 0 END,
      (SELECT count(*) FROM public.search_adhkar_hybrid('الصباح', NULL, 20))
    ]$c$;
  -- Content fingerprint of the 3 tables, compared before and after the write probes.
  v_fp_sql      text := $f$
    SELECT md5(
      (SELECT count(*)::text || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '-')
         FROM public.adhkar x) || '|' ||
      (SELECT count(*)::text || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '-')
         FROM public.types x) || '|' ||
      (SELECT count(*)::text || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '-')
         FROM public.adhkar_types x))$f$;
  v_admin       text;
  v_role        text;
  v_tbl         text;
  v_cat         text;
  v_i           integer;
  v_missing     text;
  v_sig         text;
  v_bad         bigint;
  v_n           bigint;
  v_n1          bigint;
  v_n2          bigint;
  v_total       bigint;
  v_ids         text[];
  v_ids_b       text[];
  v_pairs       text[][];
  v_same        boolean;
  v_expected    bigint[];
  v_seen        bigint[];
  v_fp_before   text;
  v_fp_after    text;
  v_err         text;
  v_msg         text;
  v_state       text;
  v_rows        integer;
  v_out         text;
  v_detail      text;
  v_pass        boolean;
  v_role_ok     boolean := true;
  v_probes      text[];
  v_adhkar_id   uuid;
  v_type_id     uuid;
  v_at_id       uuid;
  v_free_a      uuid;
  v_free_t      uuid;
  v_def         text;
  v_mc          integer;
  v_k           integer;
  v_hits        integer;
BEGIN
  v_admin := current_user;

  -- ───── SCHEMA INVENTORY (FR-001, SC-002) ──────────────────────────────
  SELECT string_agg(e.col, ', ' ORDER BY e.ord)
  INTO v_missing
  FROM (VALUES (1, 'title_ar'), (2, 'title_en'), (3, 'is_daily_routine')) AS e(ord, col)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'types' AND c.column_name = e.col
  );
  RETURN QUERY SELECT 'schema.types_columns', 'schema', v_missing IS NULL,
                      'expected 3 columns on public.types; missing: ' || coalesce(v_missing, 'none');

  SELECT string_agg(e.col, ', ' ORDER BY e.ord)
  INTO v_missing
  FROM (VALUES
    (1, 'bless_en'), (2, 'narrator_ar'), (3, 'narrator_en'), (4, 'source_book_ar'),
    (5, 'source_book_en'), (6, 'hadith_number'), (7, 'grade_ar'), (8, 'grade_en'),
    (9, 'source_url'), (10, 'hisn_number'), (11, 'situation_tags'), (12, 'search_text'),
    (13, 'search_tsv'), (14, 'embedding')
  ) AS e(ord, col)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema = 'public' AND c.table_name = 'adhkar' AND c.column_name = e.col
  );
  RETURN QUERY SELECT 'schema.adhkar_columns', 'schema', v_missing IS NULL,
                      'expected 14 columns on public.adhkar; missing: ' || coalesce(v_missing, 'none');

  SELECT string_agg(e.idx || ' (on ' || e.tbl || ')', ', ' ORDER BY e.ord)
  INTO v_missing
  FROM (VALUES
    (1, 'types_name_unique_idx', 'types'),
    (2, 'adhkar_types_dhikr_type_unique_idx', 'adhkar_types'),
    (3, 'adhkar_hisn_number_unique_idx', 'adhkar'),
    (4, 'adhkar_search_tsv_gin_idx', 'adhkar'),
    (5, 'adhkar_embedding_hnsw_idx', 'adhkar')
  ) AS e(ord, idx, tbl)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_indexes i
    WHERE i.schemaname = 'public' AND i.indexname = e.idx AND i.tablename = e.tbl
  );
  RETURN QUERY SELECT 'schema.indexes', 'schema', v_missing IS NULL,
                      'expected 5 indexes; missing: ' || coalesce(v_missing, 'none');

  SELECT string_agg(f.sig, ', ')
  INTO v_missing
  FROM unnest(ARRAY[
    'public.normalize_arabic(text)',
    'public.build_or_tsquery(text)',
    'public.fetch_adhkar_by_type_v2(text)',
    'public.search_adhkar_hybrid(text, extensions.vector, integer, double precision, double precision, integer)'
  ]) AS f(sig)
  WHERE to_regprocedure(f.sig) IS NULL;
  RETURN QUERY SELECT 'schema.functions', 'schema', v_missing IS NULL,
                      'expected 4 functions; missing: ' || coalesce(v_missing, 'none');

  -- ───── DAILY CATEGORIES, CORE INTEGRITY & SEARCH TEXT (FR-003, FR-004, FR-013, FR-028) ─────
  SELECT count(*)
  INTO v_n
  FROM public.types
  WHERE name = ANY (v_cats)
    AND btrim(coalesce(title_ar, '')) <> ''
    AND btrim(coalesce(title_en, '')) <> ''
    AND is_daily_routine IS TRUE;
  RETURN QUERY SELECT 'data.daily_categories', 'data', v_n = 4,
                      format('%s of 4 categories titled and flagged daily routine', v_n);

  SELECT count(*) FILTER (WHERE search_text IS NULL OR btrim(search_text) = ''), count(*)
  INTO v_bad, v_total
  FROM public.adhkar;
  RETURN QUERY SELECT 'data.search_text_complete', 'data', v_bad = 0,
                      format('%s of %s Adhkar lack search text', v_bad, v_total);

  SELECT count(*)
  INTO v_bad
  FROM public.adhkar
  WHERE id IS NULL OR dhikr IS NULL OR btrim(dhikr) = '' OR repeat IS NULL;
  RETURN QUERY SELECT 'data.core_non_null', 'data', v_bad = 0,
                      format('%s Adhkar violate the core contract (id, dhikr, repeat non-null)', v_bad);

  -- Informational on purpose: SPEC-004 fills the Citation fields later, and
  -- this script must stay green afterwards. SPEC-002 sign-off reads the count.
  SELECT count(*) FILTER (WHERE
         btrim(coalesce(narrator_ar, '')) <> '' OR btrim(coalesce(narrator_en, '')) <> ''
      OR btrim(coalesce(source_book_ar, '')) <> '' OR btrim(coalesce(source_book_en, '')) <> ''
      OR btrim(coalesce(hadith_number, '')) <> '' OR btrim(coalesce(grade_ar, '')) <> ''
      OR btrim(coalesce(grade_en, '')) <> '' OR btrim(coalesce(source_url, '')) <> ''
      OR btrim(coalesce(bless_en, '')) <> ''), count(*)
  INTO v_bad, v_total
  FROM public.adhkar;
  RETURN QUERY SELECT 'data.citation_inventory', 'data', true,
                      format('populated_citation_rows=%s / %s (informational)', v_bad, v_total);

  -- ───── v1 <-> v2 PARITY (FR-005, FR-006, SC-005) ──────────────────────
  SELECT string_agg(p.parameter_name || ' ' || p.data_type, ', ' ORDER BY p.ordinal_position)
  INTO v_sig
  FROM pg_proc pr
  JOIN information_schema.parameters p
    ON p.specific_schema = 'public'
   AND p.specific_name = pr.proname || '_' || pr.oid::text
   AND p.parameter_mode = 'OUT'
  WHERE pr.pronamespace = 'public'::regnamespace AND pr.proname = 'fetch_adhkar_by_type';
  RETURN QUERY SELECT 'parity.v1_signature', 'parity',
                      v_sig = 'id uuid, dhikr text, translation text, transliteration text, bless text, repeat bigint, audio text',
                      'fetch_adhkar_by_type returns: ' || coalesce(v_sig, 'no OUT columns');

  FOR v_cat IN SELECT unnest(v_cats) LOOP
    SELECT count(v1_ord), count(v2_ord),
           count(*) FILTER (WHERE v1_ord IS NULL OR v2_ord IS NULL
                             OR v1_id IS DISTINCT FROM v2_id
                             OR v1_dhikr IS DISTINCT FROM v2_dhikr
                             OR v1_translation IS DISTINCT FROM v2_translation
                             OR v1_transliteration IS DISTINCT FROM v2_transliteration
                             OR v1_bless IS DISTINCT FROM v2_bless
                             OR v1_repeat IS DISTINCT FROM v2_repeat
                             OR v1_audio IS DISTINCT FROM v2_audio)
    INTO v_n1, v_n2, v_bad
    FROM (
      WITH v1 AS (
        SELECT * FROM public.fetch_adhkar_by_type(v_cat)
        WITH ORDINALITY AS t(id, dhikr, translation, transliteration, bless, repeat, audio, ord)
      ), v2 AS (
        SELECT * FROM public.fetch_adhkar_by_type_v2(v_cat)
        WITH ORDINALITY AS t(id, dhikr, translation, transliteration, bless, bless_en, repeat, audio,
                             narrator_ar, narrator_en, source_book_ar, source_book_en, hadith_number,
                             grade_ar, grade_en, source_url, hisn_number, ord)
      )
      SELECT v1.ord, v1.id, v1.dhikr, v1.translation, v1.transliteration, v1.bless, v1.repeat, v1.audio,
             v2.ord, v2.id, v2.dhikr, v2.translation, v2.transliteration, v2.bless, v2.repeat, v2.audio
      FROM v1
      FULL OUTER JOIN v2 ON v1.ord = v2.ord
    ) AS j(v1_ord, v1_id, v1_dhikr, v1_translation, v1_transliteration, v1_bless, v1_repeat, v1_audio,
           v2_ord, v2_id, v2_dhikr, v2_translation, v2_transliteration, v2_bless, v2_repeat, v2_audio);
    RETURN QUERY SELECT 'parity.' || v_cat, 'parity', v_bad = 0,
                        format('v1=%s rows, v2=%s rows, %s positions differ in order or the 7 v1 values',
                               v_n1, v_n2, v_bad);
  END LOOP;

  -- ───── READ-ONLY RLS & GRANTS (FR-009, FR-010, SC-003) ────────────────
  SELECT string_agg(e.tbl, ', ' ORDER BY e.ord)
  INTO v_missing
  FROM (VALUES (1, 'adhkar'), (2, 'types'), (3, 'adhkar_types')) AS e(ord, tbl)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = e.tbl AND c.relrowsecurity
  );
  RETURN QUERY SELECT 'rls.enabled', 'rls', v_missing IS NULL,
                      'row level security not enabled on: ' || coalesce(v_missing, 'none');

  SELECT coalesce(string_agg(p.tablename || '.' || p.policyname || ' (' || p.cmd || ' to '
                            || array_to_string(p.roles::text[], ',') || ')', '; ' ORDER BY p.policyname), '')
  INTO v_detail
  FROM pg_policies p
  WHERE p.schemaname = 'public' AND p.tablename = ANY (v_tables)
    AND p.cmd <> 'SELECT'
    AND p.roles::text[] && (v_roles || ARRAY['public']::text[]);
  RETURN QUERY SELECT 'rls.no_write_policies', 'rls', v_detail = '',
                      CASE WHEN v_detail = '' THEN 'no INSERT/UPDATE/DELETE/ALL policy for a public role'
                           ELSE 'write policies for a public role: ' || v_detail END;

  SELECT string_agg(r.role || '@' || t.tbl, ', ')
  INTO v_missing
  FROM unnest(v_roles) AS r(role)
  CROSS JOIN unnest(v_tables) AS t(tbl)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_policies p
    WHERE p.schemaname = 'public' AND p.tablename = t.tbl
      AND p.cmd = 'SELECT' AND p.permissive::text = 'PERMISSIVE'
      AND p.roles::text[] && ARRAY[r.role, 'public']
  );
  RETURN QUERY SELECT 'rls.select_policy_coverage', 'rls', v_missing IS NULL,
                      'no permissive SELECT policy for: ' || coalesce(v_missing, 'none');

  SELECT string_agg(r.role || '@' || t.tbl || ':' || w.priv, ', ')
  INTO v_missing
  FROM unnest(v_roles) AS r(role)
  CROSS JOIN unnest(v_tables) AS t(tbl)
  CROSS JOIN unnest(ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) AS w(priv)
  WHERE has_table_privilege(r.role, 'public.' || t.tbl, w.priv);
  RETURN QUERY SELECT 'rls.no_write_privileges', 'rls', v_missing IS NULL,
                      'write privileges still held: ' || coalesce(v_missing, 'none');

  SELECT string_agg(r.role || '@' || f.sig, ', ')
  INTO v_missing
  FROM unnest(v_roles) AS r(role)
  CROSS JOIN unnest(ARRAY[
    'public.normalize_arabic(text)',
    'public.build_or_tsquery(text)',
    'public.fetch_adhkar_by_type_v2(text)',
    'public.search_adhkar_hybrid(text, extensions.vector, integer, double precision, double precision, integer)'
  ]) AS f(sig)
  WHERE to_regprocedure(f.sig) IS NULL
     OR NOT has_function_privilege(r.role, to_regprocedure(f.sig), 'EXECUTE');
  RETURN QUERY SELECT 'rls.function_execute', 'rls', v_missing IS NULL,
                      'EXECUTE missing for: ' || coalesce(v_missing, 'none');

  -- ───── FORCED-ROLLBACK ROLE TESTS (FR-011, SC-003) ────────────────────
  -- SET LOCAL ROLE lasts until the end of the transaction, so each role block
  -- must end in a rollback. Rolling the subtransaction back is what restores
  -- the owner role and the owner's session settings.
  EXECUTE v_counts_sql INTO v_expected;

  FOR v_role IN SELECT unnest(v_roles) LOOP
    v_err := NULL;
    BEGIN
      EXECUTE format('SET LOCAL ROLE %I', v_role);
      EXECUTE v_counts_sql INTO v_seen;
      RAISE EXCEPTION USING ERRCODE = 'SP002', MESSAGE = '__forced_rollback__';
    EXCEPTION
      WHEN SQLSTATE 'SP002' THEN NULL;
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
        v_err := SQLSTATE || ' ' || v_msg;
    END;
    v_role_ok := v_role_ok AND current_user = v_admin;
    RETURN QUERY SELECT 'role.reads', v_role,
                        v_err IS NULL AND v_role_ok AND coalesce(v_seen = v_expected, false),
                        CASE
                          WHEN v_err IS NULL THEN format('row counts as %s = as owner: %s', v_role,
                             CASE WHEN v_seen = v_expected THEN 'yes' ELSE 'NO (' || coalesce(array_to_string(v_seen, '/'), 'null') || ')' END)
                          ELSE 'ERROR ' || v_err
                        END;
  END LOOP;

  -- Probe statements are built as the owner, with values that are valid if a
  -- write does go through, so only the permission system can reject them.
  -- UPDATE and DELETE target rows no membership references, so a foreign key
  -- cannot be what rejects the statement on a writable database.
  EXECUTE v_fp_sql INTO v_fp_before;

  SELECT coalesce(
    (SELECT a.id FROM public.adhkar a
      WHERE NOT EXISTS (SELECT 1 FROM public.adhkar_types x WHERE x.dhikr_id = a.id)
      ORDER BY a.id LIMIT 1),
    (SELECT id FROM public.adhkar ORDER BY id LIMIT 1)
  ) INTO v_adhkar_id;
  SELECT coalesce(
    (SELECT t.id FROM public.types t
      WHERE NOT EXISTS (SELECT 1 FROM public.adhkar_types x WHERE x.type_id = t.id)
      ORDER BY t.id LIMIT 1),
    (SELECT id FROM public.types ORDER BY id LIMIT 1)
  ) INTO v_type_id;
  SELECT id INTO v_at_id FROM public.adhkar_types ORDER BY id LIMIT 1;
  SELECT a.id, t.id INTO v_free_a, v_free_t
  FROM public.adhkar a
  CROSS JOIN public.types t
  WHERE NOT EXISTS (
    SELECT 1 FROM public.adhkar_types x WHERE x.dhikr_id = a.id AND x.type_id = t.id
  )
  ORDER BY a.id, t.id
  LIMIT 1;

  v_probes := ARRAY[
    format('INSERT INTO public.adhkar (id, dhikr, repeat) VALUES (%L, %L, 1)', gen_random_uuid(), '__spec_002_probe__'),
    format('UPDATE public.adhkar SET dhikr = dhikr WHERE id = %L', v_adhkar_id),
    format('DELETE FROM public.adhkar WHERE id = %L', v_adhkar_id),
    format('INSERT INTO public.types (name) VALUES (%L)', '__spec_002_probe_' || gen_random_uuid()),
    format('UPDATE public.types SET name = name WHERE id = %L', v_type_id),
    format('DELETE FROM public.types WHERE id = %L', v_type_id),
    format('INSERT INTO public.adhkar_types (dhikr_id, type_id, "order") VALUES (%L, %L, 2147483647)', v_free_a, v_free_t),
    format('UPDATE public.adhkar_types SET "order" = "order" WHERE id = %L', v_at_id),
    format('DELETE FROM public.adhkar_types WHERE id = %L', v_at_id)
  ];

  FOR v_role IN SELECT unnest(v_roles) LOOP
    FOR v_tbl IN SELECT unnest(v_tables) LOOP
      v_detail := '';
      v_pass := true;
      FOR v_i IN 0..2 LOOP
        v_rows := NULL;
        v_state := NULL;
        v_msg := NULL;
        -- The role switch sits outside the statement's own handler, so a
        -- failed switch is never counted as a rejected write. The outer
        -- rollback is what gives the owner role back in every path.
        BEGIN
          EXECUTE format('SET LOCAL ROLE %I', v_role);
          BEGIN
            EXECUTE v_probes[(array_position(v_tables, v_tbl) - 1) * 3 + v_i + 1];
            GET DIAGNOSTICS v_rows = ROW_COUNT;
          EXCEPTION
            WHEN insufficient_privilege THEN
              GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
              v_state := '42501';
            WHEN OTHERS THEN
              GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
          END;
          RAISE EXCEPTION USING ERRCODE = 'SP002', MESSAGE = '__forced_rollback__';
        EXCEPTION
          WHEN SQLSTATE 'SP002' THEN NULL;
          WHEN OTHERS THEN
            GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
        END;
        v_role_ok := v_role_ok AND current_user = v_admin;
        -- Only the table's own permission or RLS error is a real rejection;
        -- a 42501 from another source (for example a sequence the role cannot
        -- use) is not.
        IF v_state = '42501'
           AND v_msg ~* '^(permission denied for table|new row violates row-level security policy for table)' THEN
          v_out := '42501';
        ELSIF v_state IS NULL AND coalesce(v_rows, 0) > 0 THEN
          v_out := format('NOT REJECTED, %s row(s) written (rolled back)', v_rows);
        ELSIF v_state IS NULL THEN
          v_out := 'not rejected, 0 rows (filtered, no error)';
        ELSE
          v_out := 'SQLSTATE ' || coalesce(v_state, '?') || ' ' || coalesce(v_msg, '');
        END IF;
        v_pass := v_pass AND v_out = '42501';
        v_detail := v_detail || CASE WHEN v_i > 0 THEN '; ' ELSE '' END || v_verbs[v_i + 1] || '=' || v_out;
      END LOOP;
      RETURN QUERY SELECT 'role.write.' || v_tbl, v_role, v_pass AND v_role_ok,
                          v_detail || ' (expected 42501 for every statement)';
    END LOOP;
  END LOOP;

  EXECUTE v_fp_sql INTO v_fp_after;
  RETURN QUERY SELECT 'integrity.zero_rows_mutated', 'integrity',
                      v_fp_after = v_fp_before AND current_user = v_admin AND v_role_ok,
                      CASE WHEN v_fp_after = v_fp_before THEN 'table fingerprints unchanged' ELSE 'TABLE CONTENT CHANGED' END
                      || CASE WHEN v_role_ok AND current_user = v_admin THEN '; owner role restored' ELSE '; ROLE NOT RESTORED' END;

  -- ───── TIE-BREAKER & NORMALIZATION (FR-018, FR-019) ───────────────────
  v_def := pg_get_functiondef(to_regprocedure('public.search_adhkar_hybrid(text, extensions.vector, integer, double precision, double precision, integer)'));
  v_hits := coalesce(regexp_count(v_def, 'a\.id\s+asc', 1, 'i'), 0);
  RETURN QUERY SELECT 'search.tie_breakers', 'search', v_hits >= 3,
                      format('%s "a.id ASC" tie-breakers in search_adhkar_hybrid (expected 3: both rank windows and the final ORDER BY)', v_hits);

  -- Same query twice, and a small limit must return the head of a larger one:
  -- that is what breaks when tied ranks are ordered arbitrarily.
  EXECUTE format(v_ids_sql, v_search_cols) INTO v_ids USING 'الصباح', 5;
  EXECUTE format(v_ids_sql, v_search_cols) INTO v_ids_b USING 'الصباح', 5;
  v_same := v_ids = v_ids_b AND cardinality(v_ids) > 0;
  v_detail := CASE WHEN v_same THEN 'repeat identical' ELSE 'repeat DIFFERS' END;
  EXECUTE format(v_ids_sql, v_search_cols) INTO v_ids_b USING 'الصباح', 20;
  IF cardinality(v_ids_b) >= cardinality(v_ids) AND v_ids = v_ids_b[1:cardinality(v_ids)] THEN
    v_detail := v_detail || '; limit 5 is the head of limit 20';
  ELSE
    v_detail := v_detail || '; limit 5 is NOT the head of limit 20';
    v_same := false;
  END IF;
  RETURN QUERY SELECT 'search.repeatable', 'search', v_same, v_detail;

  v_pass := true;
  v_detail := '';
  v_pairs := ARRAY[
    ['أَذْكَارُ الصَّــبَاحِ', 'اذكار الصباح'],
    ['إذكار الصباح', 'اذكار الصباح'],
    ['أذكار الصلاة', 'اذكار الصلاه']
  ];
  FOR v_i IN SELECT generate_subscripts(v_pairs, 1) LOOP
    EXECUTE format(v_ids_sql, v_search_cols) INTO v_ids USING v_pairs[v_i][1], 20;
    EXECUTE format(v_ids_sql, v_search_cols) INTO v_ids_b USING v_pairs[v_i][2], 20;
    EXECUTE 'SELECT public.build_or_tsquery($1) IS NOT DISTINCT FROM public.build_or_tsquery($2)'
    INTO v_same USING v_pairs[v_i][1], v_pairs[v_i][2];
    v_pass := v_pass AND v_same AND v_ids = v_ids_b;
    v_detail := v_detail || CASE WHEN v_i > 1 THEN '; ' ELSE '' END
                || CASE WHEN v_same AND v_ids = v_ids_b THEN 'same' ELSE 'DIFFERENT' END
                || format(' (%s rows)', coalesce(cardinality(v_ids), 0));
  END LOOP;
  RETURN QUERY SELECT 'search.normalization_variants', 'search', v_pass,
                      'diacritics+tatweel, alef variants, ta marbuta return the same rows as the plain spelling: ' || v_detail;

  RETURN QUERY SELECT 'search.normalize_rules', 'search',
    public.normalize_arabic('أَذْكَارُ الصَّــبَاحِ') = 'اذكار الصباح'
    AND public.normalize_arabic('ٱلقرآن') = 'القران'
    AND public.normalize_arabic('على سوى') = 'علي سوي'
    AND public.normalize_arabic('أذكار الصلاة') = 'اذكار الصلاه'
    AND public.normalize_arabic('الصباح') = 'الصباح'
    AND public.normalize_arabic('رؤية') = 'رؤيه'
    AND public.normalize_arabic('الرئاسة') = 'الرئاسه'
    AND public.build_or_tsquery('أ ب الصباح')::text = public.build_or_tsquery('الصباح')::text
    AND public.build_or_tsquery('الصباح')::text <> public.build_or_tsquery('صباح')::text
    AND public.build_or_tsquery('َُِّْ') IS NULL
    AND public.build_or_tsquery('!!!') IS NULL,
    'strips [U+064B-U+065F, U+0670, U+0640], folds alef/ya/ta marbuta, drops 1-char tokens; keeps the ال prefix and ؤ/ئ';

  v_err := NULL;
  BEGIN
    SELECT count(*) INTO v_n1 FROM public.search_adhkar_hybrid('الصباح', NULL, 20);
    SELECT count(*) INTO v_n2 FROM public.search_adhkar_hybrid('morning', NULL, 20);
    SELECT count(*) INTO v_n FROM public.search_adhkar_hybrid('الصباح morning', NULL, 20);
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      v_err := SQLSTATE || ' ' || v_msg;
  END;
  RETURN QUERY SELECT 'search.keyword_queries', 'search',
                      v_err IS NULL AND v_n1 > 0 AND v_n2 > 0 AND v_n > 0,
                      CASE WHEN v_err IS NULL
                           THEN format('rows: Arabic=%s, English=%s, mixed=%s', v_n1, v_n2, v_n)
                           ELSE 'ERROR ' || v_err END;

  v_err := NULL;
  v_bad := 0;
  BEGIN
    SELECT count(*) FILTER (WHERE n > 0) INTO v_bad
    FROM (VALUES (''), ('   '), ('!!!'), ('َُِّْ'), ('أ ب'), ('a b')) AS q(txt)
    CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.search_adhkar_hybrid(q.txt, NULL, 20)) s;
  EXCEPTION
    WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
      v_err := SQLSTATE || ' ' || v_msg;
  END;
  RETURN QUERY SELECT 'search.unusable_queries', 'search', v_err IS NULL AND v_bad = 0,
                      CASE WHEN v_err IS NULL
                           THEN format('%s of 6 blank / punctuation / diacritics-only / 1-char-token queries returned rows', v_bad)
                           ELSE 'ERROR ' || v_err END;

  -- Direct RPC callers can send any integer; unclamped negatives raise 2201W
  -- (negative LIMIT) and a negative rrf_k raises 22012 (division by zero).
  v_err := NULL;
  v_bad := 0;
  FOR v_i IN 0..6 LOOP
    v_mc := (ARRAY[0, -5, NULL, 99, 8, 8, 8])[v_i + 1];
    v_k := (ARRAY[50, 50, 50, 50, 0, -1, NULL])[v_i + 1];
    BEGIN
      EXECUTE 'SELECT count(*) FROM public.search_adhkar_hybrid($1, NULL, $2, 1.0, 1.5, $3)'
      INTO v_n USING 'الصباح', v_mc, v_k;
      IF v_n > 20 THEN v_bad := v_bad + 1; END IF;
    EXCEPTION
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_msg = MESSAGE_TEXT;
        v_err := format('match_count=%s, rrf_k=%s: %s %s', v_mc, v_k, SQLSTATE, v_msg);
        EXIT;
    END;
  END LOOP;
  RETURN QUERY SELECT 'search.parameter_clamping', 'search', v_err IS NULL AND v_bad = 0,
                      CASE WHEN v_err IS NULL
                           THEN '7 out-of-range / NULL match_count and rrf_k calls succeed with at most 20 rows'
                           ELSE 'ERROR ' || v_err END;
END;
$$;

SELECT * FROM pg_temp.verify_spec_002();
