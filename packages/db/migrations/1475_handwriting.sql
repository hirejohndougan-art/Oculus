-- Handwriting read by a machine on another computer (T-217, D-1475): the
-- pages staff chose, what came back, and what a person made of it. Nothing
-- that is there changes.
--
-- STAFF ONLY: the public reader (D-080) has no privilege here, no search
-- reads this table, and none of it reaches one. A page's text (0427's
-- file_texts) is written only when a person approves it, as a person's.
--
-- One row per time a picture is sent out. `lines` is what the machine read,
-- with where each line is; `corrected` what a person has made of it so far.
-- An approved one keeps how many characters and words the machine got wrong.
-- A picture has one open row at most (waiting or draft).

CREATE TABLE public.handwriting_pages (
  organization_id uuid NOT NULL,
  id uuid NOT NULL,
  site_id uuid NOT NULL,
  record_id uuid NOT NULL,
  file_id uuid NOT NULL,
  languages text NOT NULL CONSTRAINT handwriting_pages_languages
    CHECK (languages ~ '^[a-z]{3}(_[a-z]{3,4})?(\+[a-z]{3}(_[a-z]{3,4})?){0,3}$'),
  state text NOT NULL DEFAULT 'waiting' CONSTRAINT handwriting_pages_state
    CHECK (state IN ('waiting', 'draft', 'approved', 'rejected')),
  version integer NOT NULL DEFAULT 1 CONSTRAINT handwriting_pages_version CHECK (version >= 1),
  added_by uuid NOT NULL REFERENCES public.users (id),
  added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  engine text CONSTRAINT handwriting_pages_engine CHECK (char_length(engine) BETWEEN 1 AND 100),
  width integer CONSTRAINT handwriting_pages_width CHECK (width BETWEEN 1 AND 100000),
  height integer CONSTRAINT handwriting_pages_height CHECK (height BETWEEN 1 AND 100000),
  lines jsonb CONSTRAINT handwriting_pages_lines
    CHECK (jsonb_typeof(lines) = 'array' AND octet_length(lines::text) <= 2000000),
  read_at timestamptz,
  corrected jsonb CONSTRAINT handwriting_pages_corrected
    CHECK (jsonb_typeof(corrected) = 'array' AND octet_length(corrected::text) <= 500000),
  reviewed_by uuid REFERENCES public.users (id),
  reviewed_at timestamptz,
  note text CONSTRAINT handwriting_pages_note CHECK (char_length(note) BETWEEN 1 AND 1000),
  characters integer CONSTRAINT handwriting_pages_characters CHECK (characters >= 0),
  wrong_characters integer CONSTRAINT handwriting_pages_wrong CHECK (wrong_characters >= 0),
  words integer CONSTRAINT handwriting_pages_words CHECK (words >= 0),
  wrong_words integer CONSTRAINT handwriting_pages_wrong_words CHECK (wrong_words >= 0),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
    ON DELETE CASCADE,
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
    ON DELETE CASCADE,
  FOREIGN KEY (organization_id, file_id) REFERENCES public.stored_files (organization_id, id)
    ON DELETE CASCADE,
  CONSTRAINT handwriting_pages_read CHECK (
    (lines IS NULL) = (read_at IS NULL) AND (lines IS NULL) = (engine IS NULL)
    AND (lines IS NULL) = (width IS NULL) AND (lines IS NULL) = (height IS NULL)
    AND (lines IS NOT NULL) = (state IN ('draft', 'approved', 'rejected'))),
  -- Approved or rejected only by a person.
  CONSTRAINT handwriting_pages_reviewed CHECK (
    (state IN ('approved', 'rejected')) = (reviewed_by IS NOT NULL)
    AND (reviewed_by IS NULL) = (reviewed_at IS NULL)),
  CONSTRAINT handwriting_pages_measured CHECK (
    (state = 'approved') = (characters IS NOT NULL)
    AND (characters IS NULL) = (wrong_characters IS NULL)
    AND (characters IS NULL) = (words IS NULL) AND (characters IS NULL) = (wrong_words IS NULL))
);
CREATE UNIQUE INDEX handwriting_pages_one_open
  ON public.handwriting_pages (organization_id, file_id) WHERE state IN ('waiting', 'draft');
CREATE INDEX handwriting_pages_by_site
  ON public.handwriting_pages (organization_id, site_id, state, added_at, id);
CREATE INDEX handwriting_pages_by_record
  ON public.handwriting_pages (organization_id, record_id);
