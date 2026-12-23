-- S-618: a visitor's words found on every picture of a record, not only on
-- its first ones (T-157b's public_page_word_hits, 0584).
--
-- Only a picture shown whole has its words marked: the first page of an
-- image file. The old function stopped at its first 500 hits and 100 pages
-- in file and page order over every page of every file, so a long PDF or
-- TIFF stored first used them up and the pictures after it answered few or
-- none. This one looks only at first pages, only of the files the caller
-- shows (`p_files`; NULL: every image file without an adjustment, for "does
-- this record have the words on a picture?", S-454), and shares the hits
-- out: every picture's first hit before any picture's second.
--
-- What it may see is unchanged: pages marked public whose boxes still hold
-- for their text, of the files public_record_files shows on the site, found
-- clean or stored with no scanner; `p_files` only ever narrows that.
-- The work is bounded: at most 500 pages, 10,000 words a page and about 20
-- million characters of boxes (a million words, as before).

DROP FUNCTION public.public_page_word_hits(uuid, uuid, uuid, text[], integer);

CREATE FUNCTION public.public_picture_word_hits(p_org uuid, p_site uuid, p_record uuid,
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
      -- Pages none of whose words are any term skip the walk below (the
      -- page's own search words, 0435, compared as values: nothing parsed).
      AND pg_catalog.tsvector_to_array(t.search_document) && terms.list
    ORDER BY f.n
    LIMIT 500
  ), lines AS (
    SELECT p.file_id, p.width, p.height, p.n, l.k,
           pg_catalog.regexp_match(l.line, '^([0-9]{1,6}) ([0-9]{1,6}) ([0-9]{1,6}) ([0-9]{1,6}) (.+)$') AS m
    FROM pages p
    CROSS JOIN LATERAL pg_catalog.unnest(pg_catalog.string_to_array(p.words, E'\n'))
         WITH ORDINALITY AS l(line, k)
    WHERE l.k <= 10000 AND p.read <= 20000000
  ), hits AS (
    SELECT l.file_id, l.width, l.height, l.n, l.k, l.m,
           row_number() OVER (PARTITION BY l.n ORDER BY l.k) AS turn
    FROM lines l CROSS JOIN terms
    WHERE l.m IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM pg_catalog.regexp_split_to_table(public.search_fold(l.m[5]),
                                                       '[[:space:][:punct:]]+') AS part
        WHERE part = ANY (terms.list))
  ), shared AS (
    SELECT * FROM hits ORDER BY turn, n
    LIMIT greatest(1, least(p_max_hits, 1000))
  )
  SELECT s.file_id, 1, s.width, s.height,
         s.m[1]::integer, s.m[2]::integer, s.m[3]::integer, s.m[4]::integer, s.m[5]
  FROM shared s
  ORDER BY s.n, s.k
$$;
