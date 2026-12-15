-- Where a page's words are on its image (T-157a; page text is 0427's
-- file_texts, read by OCR in 0435's pass). Numbered from N3's range (0450 to
-- 0455); the merge train renumbers it above main's highest.
--
-- STAFF ONLY: the public reader (D-080) has no privilege here. What of it a
-- visitor may see goes through public_page_word_hits below, and only for a
-- page marked public of a file the site serves.
--
-- One row per page a machine read with word boxes (Tesseract's TSV): the
-- page image's size as the engine read it, and the words one per line,
-- `<left> <top> <width> <height> <word>` in that image's pixels. The boxes
-- hold for the text they were read with: `text_md5` is the md5 of the page's
-- text when they were saved (set here, never by the writer), and a reader
-- uses them only while the page's text still has it. So a person's
-- correction leaves the old boxes unused rather than wrong, and a machine's
-- next reading writes new ones. A page's boxes go with its text (ON DELETE
-- CASCADE), so with its file.

CREATE TABLE public.file_text_words (
  organization_id uuid NOT NULL,
  file_id uuid NOT NULL,
  page integer NOT NULL CHECK (page BETWEEN 1 AND 10000),
  width integer NOT NULL CHECK (width BETWEEN 1 AND 100000),
  height integer NOT NULL CHECK (height BETWEEN 1 AND 100000),
  -- At most a million characters, no control characters but line feeds.
  words text NOT NULL CHECK (char_length(words) BETWEEN 1 AND 1000000
    AND words !~ '[\x01-\x09\x0b-\x1f\x7f]'),
  text_md5 text NOT NULL CHECK (text_md5 ~ '^[0-9a-f]{32}$'),
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, file_id, page),
  CONSTRAINT file_text_words_page FOREIGN KEY (organization_id, file_id, page)
    REFERENCES public.file_texts (organization_id, file_id, page) ON DELETE CASCADE
);

-- The boxes name the text they were saved with, at the database's time; a
-- row stays with its page.
CREATE FUNCTION public.file_text_words_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.organization_id <> OLD.organization_id
      OR NEW.file_id <> OLD.file_id OR NEW.page <> OLD.page) THEN
    RAISE EXCEPTION 'A page''s word boxes stay with its page.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'file_text_words_same_page';
  END IF;
  -- No row yet: the foreign key refuses it below.
  NEW.text_md5 := coalesce((SELECT md5(t.text) FROM public.file_texts t
                            WHERE t.organization_id = NEW.organization_id
                              AND t.file_id = NEW.file_id AND t.page = NEW.page),
                           repeat('0', 32));
  NEW.saved_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER file_text_words_guard BEFORE INSERT OR UPDATE ON public.file_text_words
  FOR EACH ROW EXECUTE FUNCTION public.file_text_words_guard();
ALTER TABLE public.file_text_words ENABLE ALWAYS TRIGGER file_text_words_guard;

-- The words a visitor searched for on one record's pages, with their boxes
-- (T-157b: IIIF Content Search): only pages marked public whose boxes still
-- hold for their text, of the files public_page_texts would show (0425's
-- public_record_files: the record a digital asset public on the site, not
-- hidden, the file not waiting for approval; found clean or stored with no
-- scanner), and only a page's first 10,000 words. `p_terms`: the folded
-- terms (search_fold, split at spaces and punctuation), 1 to 10 of them,
-- each 1 to 100 characters; a word is a hit when one of its own parts,
-- folded and split the same way, is one of them. At most `p_max_hits` hits
-- (1 to 1,000), in file, page and reading order.
CREATE FUNCTION public.public_page_word_hits(p_org uuid, p_site uuid, p_record uuid,
                                             p_terms text[], p_max_hits integer)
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
    WHERE f.v->>'scanState' = 'clean'
       OR (f.v->>'scanState' IS NULL AND NOT coalesce((f.v->>'released')::boolean, false))
  ), pages AS (
    SELECT wd.file_id, wd.page, wd.width, wd.height, wd.words, f.n
    FROM files f
    JOIN public.file_texts t ON t.organization_id = p_org AND t.file_id = f.id AND t.public
    JOIN public.file_text_words wd ON wd.organization_id = p_org AND wd.file_id = t.file_id
      AND wd.page = t.page AND wd.text_md5 = md5(t.text)
    CROSS JOIN terms
    WHERE terms.list IS NOT NULL
      -- Pages none of whose words are any term skip the walk below (the
      -- page's own search words, 0435, compared as values: nothing parsed).
      AND pg_catalog.tsvector_to_array(t.search_document) && terms.list
    ORDER BY f.n, t.page
    LIMIT 100
  ), lines AS (
    SELECT p.file_id, p.page, p.width, p.height, p.n, l.line, l.k
    FROM pages p
    CROSS JOIN LATERAL pg_catalog.unnest(pg_catalog.string_to_array(p.words, E'\n'))
         WITH ORDINALITY AS l(line, k)
    WHERE l.k <= 10000
  ), boxes AS (
    SELECT l.file_id, l.page, l.width, l.height, l.n, l.k,
           pg_catalog.regexp_match(l.line, '^([0-9]{1,6}) ([0-9]{1,6}) ([0-9]{1,6}) ([0-9]{1,6}) (.+)$') AS m
    FROM lines l
  )
  SELECT b.file_id, b.page, b.width, b.height,
         b.m[1]::integer, b.m[2]::integer, b.m[3]::integer, b.m[4]::integer, b.m[5]
  FROM boxes b CROSS JOIN terms
  WHERE b.m IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM pg_catalog.regexp_split_to_table(public.search_fold(b.m[5]),
                                                     '[[:space:][:punct:]]+') AS part
      WHERE part = ANY (terms.list))
  ORDER BY b.n, b.page, b.k
  LIMIT greatest(1, least(p_max_hits, 1000))
$$;
