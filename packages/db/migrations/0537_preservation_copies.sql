-- Preservation copies (T-144b4, D-546): a baseline TIFF made in the
-- background from a record file whose image format is at risk (John's
-- answer 5: baseline TIFF only), stored beside the original and never
-- replacing it. N17's range (round 3); built as 0537 while main was past
-- it, so the merge train renumbers it above main's highest (D-545).
--
-- A copy is the organization's content-addressed copy under
-- OCULUS_FILES_DIR like any other (M-002, D-086): counted in its quota,
-- scanned for viruses (S-040), checked by the fixity pass (T-144b2) and
-- freed only by the purge (S-052). It is STAFF ONLY: never a record file,
-- so never on a public page, in an export or under a record's image
-- rights; the public reader has no privilege on these tables.
--
-- 1. preservation_copies: one row per original content (`source_sha256`)
--    that has a copy. Written only by the background pass as
--    `system:preservation-copies`; never changed, only deleted when no
--    record file holds the original any more (the pass logs `removed`, and
--    the purge frees the copy like any removed file).
CREATE TABLE public.preservation_copies (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  source_sha256 text NOT NULL CONSTRAINT preservation_copies_source_format
    CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  sha256 text NOT NULL CONSTRAINT preservation_copies_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT preservation_copies_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 1099511627776),
  media_type text NOT NULL CONSTRAINT preservation_copies_media_type
    CHECK (media_type = 'image/tiff'),
  width integer NOT NULL CONSTRAINT preservation_copies_width CHECK (width BETWEEN 1 AND 300000),
  height integer NOT NULL CONSTRAINT preservation_copies_height CHECK (height BETWEEN 1 AND 300000),
  -- The program and version that wrote it (`oculus-tiff 1`), printable ASCII.
  made_with text NOT NULL CONSTRAINT preservation_copies_made_with_format
    CHECK (made_with ~ '^[ -~]{1,120}$' AND made_with = btrim(made_with)),
  made_by text NOT NULL CONSTRAINT preservation_copies_made_by_format
    CHECK (made_by ~ '^system:[a-z][a-z0-9_-]{0,63}$'),
  made_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, source_sha256),
  CONSTRAINT preservation_copies_not_itself CHECK (sha256 <> source_sha256)
);

CREATE INDEX preservation_copies_content ON public.preservation_copies (organization_id, sha256);

-- 2. preservation_copy_events: what happened to a copy, append-only, the
--    same kinds and columns as site_media_events (0232), for the purge.
CREATE TABLE public.preservation_copy_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT preservation_copy_events_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kind text NOT NULL CONSTRAINT preservation_copy_events_kind
    CHECK (kind IN ('placing', 'attached', 'removed')),
  -- No foreign keys: a removed copy's row is gone, and the log outlives it.
  source_sha256 text NOT NULL CONSTRAINT preservation_copy_events_source_format
    CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  sha256 text NOT NULL CONSTRAINT preservation_copy_events_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT preservation_copy_events_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 1099511627776),
  actor text NOT NULL CONSTRAINT preservation_copy_events_actor_format
    CHECK (actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  copy_mtime_ns bigint CONSTRAINT preservation_copy_events_copy_mtime
    CHECK (copy_mtime_ns IS NULL OR (kind = 'removed' AND copy_mtime_ns >= 0)),
  touch_failed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX preservation_copy_events_content
  ON public.preservation_copy_events (organization_id, sha256, occurred_at);

CREATE TRIGGER preservation_copy_events_stamp BEFORE INSERT ON public.preservation_copy_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_file_events_stamp();
CREATE TRIGGER preservation_copy_events_append_only
  BEFORE UPDATE OR DELETE ON public.preservation_copy_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER preservation_copy_events_no_truncate
  BEFORE TRUNCATE ON public.preservation_copy_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.preservation_copy_events ENABLE ALWAYS TRIGGER preservation_copy_events_stamp;
ALTER TABLE public.preservation_copy_events ENABLE ALWAYS TRIGGER preservation_copy_events_append_only;
ALTER TABLE public.preservation_copy_events ENABLE ALWAYS TRIGGER preservation_copy_events_no_truncate;

-- 3. preservation_copy_waits: an original the pass could not copy, and why:
--    `unsupported` (a format or kind of image Oculus's copier can't read,
--    such as HEIF or a 16-bit or CMYK Photoshop file), `too_large` (past the
--    size cap), `damaged` (the bytes don't decode), `unreadable` (the
--    stored copy couldn't be read now) or `no_room` (the organization's
--    quota or the disk). Each is tried again at `retry_at`; an unsupported
--    or too large image only when a newer copier (`copier`) can read more.
CREATE TABLE public.preservation_copy_waits (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  source_sha256 text NOT NULL CONSTRAINT preservation_copy_waits_source_format
    CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  reason text NOT NULL CONSTRAINT preservation_copy_waits_reason
    CHECK (reason IN ('unsupported', 'too_large', 'damaged', 'unreadable', 'no_room')),
  copier text NOT NULL CONSTRAINT preservation_copy_waits_copier_format
    CHECK (copier ~ '^[ -~]{1,120}$' AND copier = btrim(copier)),
  attempts integer NOT NULL DEFAULT 1 CONSTRAINT preservation_copy_waits_attempts
    CHECK (attempts BETWEEN 1 AND 1000000),
  noted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  retry_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id, source_sha256)
);

-- 4. A copy row: the same size as every other holder of its content, its
--    time the database's clock, and never changed in place.
CREATE FUNCTION public.preservation_copies_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A preservation copy never changes in place.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'preservation_copies_fixed';
  END IF;
  IF NOT public.stored_content_same_size(NEW.organization_id, NEW.sha256, NEW.byte_size) THEN
    RAISE EXCEPTION 'One content has one size.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'preservation_copies_same_size';
  END IF;
  NEW.made_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER preservation_copies_check BEFORE INSERT OR UPDATE ON public.preservation_copies
  FOR EACH ROW EXECUTE FUNCTION public.preservation_copies_check();
ALTER TABLE public.preservation_copies ENABLE ALWAYS TRIGGER preservation_copies_check;

-- 5. The file jobs' views and checks, with preservation copies beside the
--    other kinds of file: every kind written out again, whole, as 0232
--    did (D-171's note: a later migration that adds a kind of file writes
--    all of them out again). Kept in step with
--    api/stored-content-kinds.test.ts.
CREATE OR REPLACE VIEW public.stored_contents AS
  SELECT organization_id, sha256, byte_size FROM public.stored_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.accession_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.site_logos
  UNION ALL
  SELECT organization_id, sha256, byte_size::bigint FROM public.ead_imports WHERE in_store
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.deed_form_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.site_media
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.preservation_copies;

CREATE OR REPLACE VIEW public.stored_content_events AS
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.stored_file_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.accession_file_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.site_logo_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.deed_form_file_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.ead_import_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.site_media_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.preservation_copy_events;

CREATE OR REPLACE FUNCTION public.stored_content_kept(organization uuid, content text)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.stored_files f
                 WHERE f.organization_id = organization AND f.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.accession_files a
                 WHERE a.organization_id = organization AND a.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.site_logos l
                 WHERE l.organization_id = organization AND l.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.ead_imports e
                 WHERE e.organization_id = $1 AND e.sha256 = $2 AND e.in_store)
      OR EXISTS (SELECT 1 FROM public.deed_form_files d
                 WHERE d.organization_id = organization AND d.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.site_media m
                 WHERE m.organization_id = organization AND m.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.preservation_copies p
                 WHERE p.organization_id = organization AND p.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.file_scans s
                 WHERE s.organization_id = organization AND s.sha256 = content
                   AND s.state = 'infected')
$$;

CREATE OR REPLACE FUNCTION public.stored_content_same_size(organization uuid, content text,
  bytes bigint)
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
     AND NOT EXISTS (SELECT 1 FROM public.site_logos l
                     WHERE l.organization_id = organization AND l.sha256 = content
                       AND l.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.ead_imports e
                     WHERE e.organization_id = $1 AND e.sha256 = $2 AND e.in_store
                       AND e.byte_size <> $3)
     AND NOT EXISTS (SELECT 1 FROM public.deed_form_files d
                     WHERE d.organization_id = organization AND d.sha256 = content
                       AND d.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.site_media m
                     WHERE m.organization_id = organization AND m.sha256 = content
                       AND m.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.preservation_copies p
                     WHERE p.organization_id = organization AND p.sha256 = content
                       AND p.byte_size <> bytes)
$$;

-- 6. The fixity pass checks copies too, from when each was made: db
--    file-fixity.ts adds them to 0544's `fixity_contents` (this file sorts
--    before 0544 until the merge train renumbers it, so it can't rewrite
--    that view; D-546).
