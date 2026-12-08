-- OCR (T-117b, T-117e; D-384, D-401, D-402): which files want their text
-- read, each site's OCR languages, page text in staff search, and the page
-- text the public may see.
--
-- 1. file_text_wanted (T-117b): a stored file whose pages want reading. A
--    page image or PDF added to a record is noted here by the trigger on
--    stored_files below (as a visitor's page notes a wanted thumbnail,
--    S-194); "Read the text" on a file notes it on demand, with the
--    languages asked for. The background job's OCR pass reads a few each
--    pass and drops the note, or marks why it can't (`problem`). A note goes
--    with its file (ON DELETE CASCADE). STAFF ONLY: the public reader has no
--    privilege here.
-- 2. site_ocr_languages (T-117b): a site's OCR languages (Tesseract's
--    codes, "eng+spa", up to four). No row: "eng".
-- 3. file_texts.search_document (T-117e): the page's words for staff
--    search, folded as records' are (0007's search_fold, the 'simple'
--    configuration). STAFF ONLY, as records.search_document is.
-- 4. public_page_texts (T-117e): the text of the pages marked public, of the
--    files public on a site (0425's public_record_files, found clean or
--    stored with no scanner), for the item page and the public search
--    index. The public reader's only way to page text.

CREATE TABLE public.file_text_wanted (
  organization_id uuid NOT NULL,
  file_id uuid NOT NULL,
  -- NULL: the languages of the record's home site when the pass reads it.
  languages text CHECK (languages IS NULL OR languages ~ '^[a-z]{3}(_[a-z]{3,4})?(\+[a-z]{3}(_[a-z]{3,4})?){0,3}$'),
  requested_by text NOT NULL CHECK (
    requested_by ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 1000),
  tried_at timestamptz,
  -- Why it isn't read: `too_large` (past the pass's limits), `unreadable`
  -- (the engine refused it), `no_language` (none of its languages is
  -- installed), `failed` and `timeout` (tried again a few times).
  problem text CHECK (problem IS NULL OR problem IN
    ('too_large', 'unreadable', 'no_language', 'failed', 'timeout')),
  PRIMARY KEY (organization_id, file_id),
  CONSTRAINT file_text_wanted_file FOREIGN KEY (organization_id, file_id)
    REFERENCES public.stored_files (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX file_text_wanted_next ON public.file_text_wanted (requested_at, organization_id, file_id);

-- A page image (any image but SVG) or a PDF added to a record wants its text
-- read. A note already there (asked for by a person) is kept.
CREATE FUNCTION public.stored_files_want_text() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.media_type LIKE 'image/%' AND NEW.media_type <> 'image/svg+xml')
      OR NEW.media_type = 'application/pdf' THEN
    INSERT INTO public.file_text_wanted (organization_id, file_id, requested_by)
    VALUES (NEW.organization_id, NEW.id, 'system:ocr')
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER stored_files_want_text AFTER INSERT ON public.stored_files
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_want_text();
ALTER TABLE public.stored_files ENABLE ALWAYS TRIGGER stored_files_want_text;

CREATE TABLE public.site_ocr_languages (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  languages text NOT NULL CHECK (languages ~ '^[a-z]{3}(_[a-z]{3,4})?(\+[a-z]{3}(_[a-z]{3,4})?){0,3}$'),
  set_by uuid NOT NULL REFERENCES public.users (id),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE
);

-- Staff search over page text (T-117e): the first 100,000 characters (all a
-- page may hold), folded as records' documents are. A stored generated
-- column, so no writer keeps it and none can set it. Rebuilt with the
-- records' documents when search_fold changes (0007's note): drop and add
-- this column again in that migration.
ALTER TABLE public.file_texts
  ADD COLUMN search_document tsvector GENERATED ALWAYS AS (
    to_tsvector('pg_catalog.simple'::regconfig,
      left(coalesce(public.search_fold(left(text, 100000)), ''), 100000))) STORED;

CREATE INDEX file_texts_search ON public.file_texts USING gin (search_document);

-- The page text the public may see of one record on one site (T-117e,
-- D-402): pages marked public, of the files 0425's public_record_files
-- answers (the record a digital asset public on the site, not hidden, the
-- file not waiting for approval), found clean or stored with no scanner
-- (never pending, failed, infected or released and not found clean since),
-- in the files' order and page order. At most `p_max_chars` characters in
-- all (from 1 to 1,000,000; the last page cut) and 1,000 pages. `machine`:
-- read by a machine and not yet checked by a person.
CREATE FUNCTION public.public_page_texts(p_org uuid, p_site uuid, p_record uuid,
                                         p_max_chars integer)
RETURNS TABLE (file_id uuid, page integer, text text, machine boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH files AS (
    SELECT (f.v->>'id')::uuid AS id, f.n
    FROM jsonb_array_elements(public.public_record_files(p_org, p_site, p_record))
         WITH ORDINALITY AS f(v, n)
    WHERE f.v->>'scanState' = 'clean'
       OR (f.v->>'scanState' IS NULL AND NOT coalesce((f.v->>'released')::boolean, false))
  ), pages AS (
    SELECT t.file_id, t.page, t.text, t.source = 'machine' AS machine, f.n
    FROM files f
    JOIN public.file_texts t ON t.organization_id = p_org AND t.file_id = f.id AND t.public
    ORDER BY f.n, t.page
    LIMIT 1000
  ), counted AS (
    SELECT p.*, coalesce(sum(char_length(p.text)) OVER (
             ORDER BY p.n, p.page ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before
    FROM pages p
  )
  SELECT c.file_id, c.page,
         left(c.text, (greatest(1, least(p_max_chars, 1000000)) - c.before)::integer),
         c.machine
  FROM counted c
  WHERE c.before < greatest(1, least(p_max_chars, 1000000))
  ORDER BY c.n, c.page
$$;
