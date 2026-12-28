-- Finding a visitor's words on scanned pictures without folding every word of
-- every page (S-1630; full review, run F14). 0815's public_picture_word_hits:
-- the same rule, the same answer, the same privileges.
--
-- It folded (search_fold) and split every word of each page that has one of
-- the words asked for: about 0.17 seconds for a newspaper page of 5,000
-- words. A page of search results asks it of every result, only to know
-- whether there is a hit, so 24 newspaper pages took 4 seconds, and an item
-- with 100 of them 16, past the 5 a public read is given.
--
-- Now a word is first held against one pattern of the words asked for, and
-- only one that may match is taken apart as before (a plain ASCII word folds
-- to its lower case, so it needs no search_fold for that); and a page is read
-- only until it has given as many hits as can be used. OFFSET 0 keeps the
-- planner from running the dear checks first. The same 100 pages: 0.1 seconds.

CREATE OR REPLACE FUNCTION public.public_picture_word_hits(p_org uuid, p_site uuid, p_record uuid,
                                                p_terms text[], p_files uuid[], p_max_hits integer)
RETURNS TABLE (file_id uuid, page integer, width integer, height integer,
               x integer, y integer, w integer, h integer, word text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH terms AS (
    SELECT array_agg(DISTINCT t) AS list
    FROM unnest(p_terms[1:10]) AS t
    WHERE t IS NOT NULL AND char_length(t) BETWEEN 1 AND 100
  ), sought AS (
    -- Any of the terms as a whole word. One with a space or punctuation in it
    -- is never one: a word is split there.
    SELECT '(^|[[:space:][:punct:]])('
           || string_agg(regexp_replace(t, '([^[:alnum:]])', '\\\1', 'g'), '|')
           || ')([[:space:][:punct:]]|$)' AS pattern
    FROM terms, unnest(terms.list) AS t
    WHERE t !~ '[[:space:][:punct:]]'
  ), files AS (
    SELECT (f.v->>'id')::uuid AS id, f.n
    FROM jsonb_array_elements(public.public_record_files(p_org, p_site, p_record))
         WITH ORDINALITY AS f(v, n)
    WHERE (f.v->>'scanState' = 'clean'
           OR (f.v->>'scanState' IS NULL AND NOT coalesce((f.v->>'released')::boolean, false)))
      AND CASE WHEN p_files IS NULL
               THEN f.v->>'mediaType' LIKE 'image/%' AND f.v->>'adjust' IS NULL
               ELSE (f.v->>'id')::uuid = ANY (p_files) END
  ), pages AS (
    SELECT wd.file_id, wd.width, wd.height, wd.words, f.n,
           sum(char_length(wd.words)) OVER (ORDER BY f.n) AS read
    FROM files f
    JOIN public.file_texts t ON t.organization_id = p_org AND t.file_id = f.id
      AND t.page = 1 AND t.public
    JOIN public.file_text_words wd ON wd.organization_id = p_org AND wd.file_id = t.file_id
      AND wd.page = t.page AND wd.text_md5 = md5(t.text)
    CROSS JOIN terms
    WHERE terms.list IS NOT NULL
      -- Pages none of whose words are any term skip the walk below (0815).
      AND pg_catalog.tsvector_to_array(t.search_document) && terms.list
    ORDER BY f.n
    LIMIT 500
  ), hits AS (
    SELECT p.file_id, p.width, p.height, p.n, h.k, h.m,
           row_number() OVER (PARTITION BY p.n ORDER BY h.k) AS turn
    FROM pages p
    CROSS JOIN terms
    CROSS JOIN sought
    CROSS JOIN LATERAL (
      SELECT c.k, b.m
      FROM (
        SELECT l.k, l.line
        FROM pg_catalog.unnest(pg_catalog.string_to_array(p.words, E'\n'))
             WITH ORDINALITY AS l(line, k)
        WHERE l.k <= 10000
          AND CASE WHEN octet_length(l.line) = char_length(l.line) THEN lower(l.line)
                   ELSE public.search_fold(l.line) END ~ sought.pattern
        OFFSET 0
      ) c
      CROSS JOIN LATERAL (SELECT pg_catalog.regexp_match(c.line,
        '^([0-9]{1,6}) ([0-9]{1,6}) ([0-9]{1,6}) ([0-9]{1,6}) (.+)$') AS m) b
      WHERE b.m IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM pg_catalog.regexp_split_to_table(public.search_fold(b.m[5]),
                                                         '[[:space:][:punct:]]+') AS part
          WHERE part = ANY (terms.list))
      LIMIT greatest(1, least(p_max_hits, 1000))
    ) h
    WHERE p.read <= 20000000
  ), shared AS (
    SELECT * FROM hits ORDER BY turn, n
    LIMIT greatest(1, least(p_max_hits, 1000))
  )
  SELECT s.file_id, 1, s.width, s.height,
         s.m[1]::integer, s.m[2]::integer, s.m[3]::integer, s.m[4]::integer, s.m[5]
  FROM shared s
  ORDER BY s.n, s.k
$$;
