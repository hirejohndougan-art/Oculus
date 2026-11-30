-- Scanned deeds of gift kept with their accession (T-066a, D-130). Numbered
-- 0124 (built as 0075; reserved in docs/SPRINT.md), after T-018b's loans (0119).
--
-- A deed scan is a file like a digital asset's (M-002, D-086): the bytes
-- are the organization's content-addressed copy under OCULUS_FILES_DIR,
-- shared with any asset holding the same content, scanned for viruses
-- (S-040) and freed only by the purge (S-052). Only who may reach it
-- differs: deed scans are staff-only and donor-only (D-036), never a
-- record's file, so they have their own rows and their own log, and
-- nothing that reads a record's files or its history (the audit trail,
-- the public reader, OAI-PMH, shares) can see them.
--
-- 1. accession_files: one row per file attached to an accession, the same
--    columns and rules as stored_files (0038, 0039) with the accession in
--    place of the asset. An accession holding files can't be deleted (the
--    foreign key refuses, ON DELETE NO ACTION).
CREATE TABLE public.accession_files (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT accession_files_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  accession_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT accession_files_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT accession_files_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 1099511627776),
  media_type text NOT NULL CONSTRAINT accession_files_media_type_format
    CHECK (media_type ~ '^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$'),
  claimed_type text CONSTRAINT accession_files_claimed_type_format
    CHECK (claimed_type ~ '^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$'),
  original_name text NOT NULL,
  created_by text NOT NULL CONSTRAINT accession_files_created_by_format
    CHECK (created_by ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  created_at timestamptz NOT NULL CONSTRAINT accession_files_created_at_ms
    CHECK (date_trunc('milliseconds', created_at) = created_at),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT accession_files_once_per_accession UNIQUE (organization_id, accession_id, sha256),
  CONSTRAINT accession_files_accession FOREIGN KEY (organization_id, accession_id)
    REFERENCES public.accessions (organization_id, id)
);

-- The same name rule as stored_files' (0039's version): 1 to 255 code
-- points, no control or bidirectional formatting characters, no path
-- separator.
DO $$
DECLARE
  rule text;
BEGIN
  -- Copied from stored_files' constraint, so the two never drift apart.
  SELECT pg_get_constraintdef(c.oid) INTO STRICT rule
  FROM pg_catalog.pg_constraint c
  WHERE c.conrelid = 'public.stored_files'::regclass
    AND c.conname = 'stored_files_original_name_format';
  EXECUTE 'ALTER TABLE public.accession_files ADD CONSTRAINT accession_files_original_name_format '
    || rule;
END
$$;

CREATE INDEX accession_files_content ON public.accession_files (organization_id, sha256);

-- 2. One content has one size across both kinds of file, checked for every
--    writer, in replica mode too.
CREATE FUNCTION public.stored_content_same_size(organization uuid, content text, bytes bigint)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.stored_files f
                     WHERE f.organization_id = organization AND f.sha256 = content
                       AND f.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.accession_files a
                     WHERE a.organization_id = organization AND a.sha256 = content
                       AND a.byte_size <> bytes)
$$;

CREATE OR REPLACE FUNCTION public.stored_files_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.records r
    WHERE r.organization_id = NEW.organization_id AND r.id = NEW.record_id
      AND r.kind = 'digital_asset'
  ) THEN
    RAISE EXCEPTION 'Files are attached to digital assets only.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'stored_files_asset_only';
  END IF;
  IF NOT public.stored_content_same_size(NEW.organization_id, NEW.sha256, NEW.byte_size) THEN
    RAISE EXCEPTION 'One content has one size.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'stored_files_same_size';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION public.accession_files_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT public.stored_content_same_size(NEW.organization_id, NEW.sha256, NEW.byte_size) THEN
    RAISE EXCEPTION 'One content has one size.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'accession_files_same_size';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER accession_files_check_new BEFORE INSERT ON public.accession_files
  FOR EACH ROW EXECUTE FUNCTION public.accession_files_check_new();

-- Rows never change (0038's function says so for any table).
CREATE TRIGGER accession_files_fixed BEFORE UPDATE ON public.accession_files
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_fixed();

ALTER TABLE public.accession_files ENABLE ALWAYS TRIGGER accession_files_check_new;
ALTER TABLE public.accession_files ENABLE ALWAYS TRIGGER accession_files_fixed;

-- 3. accession_file_events: what happened to a deed scan, append-only, the
--    same kinds and columns as stored_file_events (0039, 0049): `placing`
--    is committed before a copy is placed, `attached` with the row,
--    `removed` with the copy's time. The purge reads both logs as one
--    (stored_content_events below), so a content's newest event, whichever
--    kind of file it was, decides.
CREATE TABLE public.accession_file_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT accession_file_events_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kind text NOT NULL CONSTRAINT accession_file_events_kind
    CHECK (kind IN ('placing', 'attached', 'removed')),
  -- No foreign keys: a removed file's row is gone, and the log outlives it.
  file_id uuid NOT NULL,
  accession_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT accession_file_events_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT accession_file_events_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 1099511627776),
  actor text NOT NULL CONSTRAINT accession_file_events_actor_format
    CHECK (actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  copy_mtime_ns bigint CONSTRAINT accession_file_events_copy_mtime
    CHECK (copy_mtime_ns IS NULL OR (kind = 'removed' AND copy_mtime_ns >= 0)),
  touch_failed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX accession_file_events_content
  ON public.accession_file_events (organization_id, sha256, occurred_at);
CREATE INDEX accession_file_events_accession
  ON public.accession_file_events (organization_id, accession_id, occurred_at);

-- The database's clock, never the caller's (0039's stamp), and append-only.
CREATE TRIGGER accession_file_events_stamp BEFORE INSERT ON public.accession_file_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_file_events_stamp();
CREATE TRIGGER accession_file_events_append_only
  BEFORE UPDATE OR DELETE ON public.accession_file_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER accession_file_events_no_truncate BEFORE TRUNCATE ON public.accession_file_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.accession_file_events ENABLE ALWAYS TRIGGER accession_file_events_stamp;
ALTER TABLE public.accession_file_events ENABLE ALWAYS TRIGGER accession_file_events_append_only;
ALTER TABLE public.accession_file_events ENABLE ALWAYS TRIGGER accession_file_events_no_truncate;

-- 4. What the file jobs read by content, both kinds of file together:
--    quotas count each content once, the scan queue scans every content
--    some file names, and the purge reads one log. Views, so each reader
--    names one source; no privilege on the tables comes with them.
CREATE VIEW public.stored_contents AS
  SELECT organization_id, sha256, byte_size FROM public.stored_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.accession_files;

CREATE VIEW public.stored_content_events AS
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.stored_file_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.accession_file_events;

-- 5. A content an accession's file names is kept, as 0049 section 4 says a
--    later table adds itself.
CREATE OR REPLACE FUNCTION public.stored_content_kept(organization uuid, content text)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.stored_files f
                 WHERE f.organization_id = organization AND f.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.accession_files a
                 WHERE a.organization_id = organization AND a.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.file_scans s
                 WHERE s.organization_id = organization AND s.sha256 = content
                   AND s.state = 'infected')
$$;
