-- The text on a file's pages (T-117a, D-384; service: file-texts.ts). Numbered
-- 0427 (reserved as 0414, then 0420 and 0424): main reached 0425 first.
--
-- STAFF ONLY: the public reader (D-080) has no privilege here. `public`
-- marks text staff chose to publish (D-033: machine-read text is staff-only
-- until someone chooses to publish it); what of it reaches a public page or
-- the public search is decided later (T-117e), and only for a published
-- file.
--
-- One row per page of one stored file (a scan, a page image, a PDF's
-- page): its text, whether a machine read it or a person wrote or checked
-- it, its languages (Tesseract's three-letter codes, "eng+spa"), the
-- engine that read it and its mean word confidence (machine text only).
-- A page's text goes with its file (ON DELETE CASCADE). Who saved it last
-- and when are stamped here, at the database's time; `version` counts saves.
--
-- A machine's reading never replaces a person's: an UPDATE of a row whose
-- source is 'person' that sets `source` to 'machine', or that a system
-- writer makes, is refused by the guard below, whatever the statement says.
-- And a machine's new reading of a page never stays public: the page is
-- taken off until a person chooses again (D-033).

CREATE TABLE public.file_texts (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  file_id uuid NOT NULL,
  page integer NOT NULL CHECK (page BETWEEN 1 AND 10000),
  -- Core's cleanPageText: no control characters but tab and line feed.
  text text NOT NULL CHECK (char_length(text) <= 100000 AND text !~ '[\x01-\x08\x0b-\x1f\x7f]'),
  source text NOT NULL CHECK (source IN ('machine', 'person')),
  languages text NOT NULL CHECK (languages ~ '^[a-z]{3}(_[a-z]{3,4})?(\+[a-z]{3}(_[a-z]{3,4})?){0,3}$'),
  engine text CHECK (engine IS NULL OR (char_length(engine) BETWEEN 1 AND 60
    AND engine !~ '[\x01-\x1f\x7f]')),
  confidence smallint CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 100),
  CONSTRAINT file_texts_machine_only CHECK (
    source = 'machine' OR (engine IS NULL AND confidence IS NULL)),
  public boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 1000000),
  saved_by text NOT NULL CHECK (
    saved_by ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, file_id, page),
  CONSTRAINT file_texts_file FOREIGN KEY (organization_id, file_id)
    REFERENCES public.stored_files (organization_id, id) ON DELETE CASCADE
);

-- Saved now, at the database's time; a page stays with its file; a machine
-- never writes over a person's text.
CREATE FUNCTION public.file_texts_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.organization_id <> OLD.organization_id OR NEW.file_id <> OLD.file_id
        OR NEW.page <> OLD.page THEN
      RAISE EXCEPTION 'A page''s text stays with its file and page.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'file_texts_same_page';
    END IF;
    -- Neither by marking it machine text nor by a system writer keeping the
    -- person mark: Oculus's own jobs save as `system:<name>`.
    IF OLD.source = 'person' AND (NEW.source = 'machine' OR NEW.saved_by LIKE 'system:%') THEN
      RAISE EXCEPTION 'A machine''s reading never replaces text a person wrote or checked.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'file_texts_person_kept';
    END IF;
    -- A machine's new reading is never public until a person chooses again
    -- (D-033).
    IF NEW.source = 'machine' AND NEW.text IS DISTINCT FROM OLD.text THEN
      NEW.public := false;
    END IF;
    NEW.version := OLD.version + 1;
  ELSE
    NEW.version := 1;
  END IF;
  NEW.saved_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER file_texts_guard BEFORE INSERT OR UPDATE ON public.file_texts
  FOR EACH ROW EXECUTE FUNCTION public.file_texts_guard();
ALTER TABLE public.file_texts ENABLE ALWAYS TRIGGER file_texts_guard;
