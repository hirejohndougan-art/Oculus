-- Photos and files a donor sends with the online deed form (T-067c2c1,
-- D-158, on D-150, D-151 and D-086). Built as 0097; numbered 0206, as
-- reserved for MT1 in docs/SPRINT.md, after T-067b's 0205 (whose signed
-- forms they belong to). Site logos' views (0137, built as 0081) and EAD
-- originals in the store (0201) are on main before it; site media (0232)
-- comes after it in name order, and 0232 writes the file jobs' views and
-- checks out again with this file's kind in them (the merge train's note
-- there).
--
-- A donor's file is a file like a deed scan's (M-002, D-086, D-130): the
-- bytes are the organization's content-addressed copy under
-- OCULUS_FILES_DIR, counted in its quota, scanned for viruses (S-040) and
-- freed only by the purge (S-052). STAFF ONLY: the public reader has no
-- privilege here; the donor who sent a file never reads it back.
--
-- 1. deed_form_files: one row per file a donor sent. It is HELD for the
--    form it was sent from (form_key: the SHA-256 of that page's seal, so
--    one opening of the form holds its own files and no other) until the
--    form is taken, when it is joined to the signed form (submission_id,
--    set once, never changed). A held file whose form is never sent is
--    deleted once the seal has run out (the service's expiry); a joined one
--    is never deleted, like the signed form itself (D-151). Only photos,
--    PDFs and plain text (a file list), at most 25 MiB each, sniffed from
--    the bytes.
CREATE TABLE public.deed_form_files (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT deed_form_files_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  template_id uuid NOT NULL,
  -- The file block it answers (core's block IDs).
  block_id text NOT NULL CONSTRAINT deed_form_files_block_id
    CHECK (block_id ~ '^[a-z][a-z0-9-]{0,39}$'),
  form_key text NOT NULL CONSTRAINT deed_form_files_form_key CHECK (form_key ~ '^[0-9a-f]{64}$'),
  submission_id uuid,
  sha256 text NOT NULL CONSTRAINT deed_form_files_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT deed_form_files_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 26214400),
  media_type text NOT NULL CONSTRAINT deed_form_files_media_type
    CHECK (media_type IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic',
                          'image/heif', 'image/avif', 'image/tiff', 'application/pdf',
                          'text/plain')),
  claimed_type text CONSTRAINT deed_form_files_claimed_type_format
    CHECK (claimed_type ~ '^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$'),
  original_name text NOT NULL,
  client_address text CONSTRAINT deed_form_files_client_address
    CHECK (client_address IS NULL OR length(client_address) <= 64),
  created_at timestamptz NOT NULL CONSTRAINT deed_form_files_created_at_ms
    CHECK (date_trunc('milliseconds', created_at) = created_at),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT deed_form_files_once_per_form UNIQUE (organization_id, form_key, block_id, sha256),
  CONSTRAINT deed_form_files_site FOREIGN KEY (organization_id, site_id)
    REFERENCES public.sites (organization_id, id),
  CONSTRAINT deed_form_files_template FOREIGN KEY (organization_id, template_id)
    REFERENCES public.deed_templates (organization_id, id),
  CONSTRAINT deed_form_files_submission FOREIGN KEY (organization_id, submission_id)
    REFERENCES public.deed_submissions (organization_id, id)
);

-- The same name rule as stored_files' (copied, so the two never drift apart).
DO $$
DECLARE
  rule text;
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO STRICT rule
  FROM pg_catalog.pg_constraint c
  WHERE c.conrelid = 'public.stored_files'::regclass
    AND c.conname = 'stored_files_original_name_format';
  EXECUTE 'ALTER TABLE public.deed_form_files ADD CONSTRAINT deed_form_files_original_name_format '
    || rule;
END
$$;

CREATE INDEX deed_form_files_content ON public.deed_form_files (organization_id, sha256);
CREATE INDEX deed_form_files_form ON public.deed_form_files (organization_id, form_key);
CREATE INDEX deed_form_files_submission ON public.deed_form_files (organization_id, submission_id)
  WHERE submission_id IS NOT NULL;
CREATE INDEX deed_form_files_held ON public.deed_form_files (created_at)
  WHERE submission_id IS NULL;

-- One content has one size across every kind of file (0133's rule, as
-- 0201 left it, now with donors' files), checked for every writer, in
-- replica mode too. ($1, $2 and $3 where ead_imports is read: it has a
-- column called content.)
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
$$;

-- A donor's file: held when it arrives, joined to a signed form once (never
-- moved to another), its content never changed; a joined file is kept.
CREATE FUNCTION public.deed_form_files_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.submission_id IS NOT NULL THEN
      RAISE EXCEPTION 'A donor''s file arrives held for its form.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deed_form_files_held';
    END IF;
    IF NOT public.stored_content_same_size(NEW.organization_id, NEW.sha256, NEW.byte_size) THEN
      RAISE EXCEPTION 'One content has one size.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deed_form_files_same_size';
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF (NEW.organization_id, NEW.id, NEW.site_id, NEW.template_id, NEW.block_id, NEW.form_key,
        NEW.sha256, NEW.byte_size, NEW.media_type, NEW.claimed_type, NEW.original_name,
        NEW.client_address, NEW.created_at)
       IS DISTINCT FROM
       (OLD.organization_id, OLD.id, OLD.site_id, OLD.template_id, OLD.block_id, OLD.form_key,
        OLD.sha256, OLD.byte_size, OLD.media_type, OLD.claimed_type, OLD.original_name,
        OLD.client_address, OLD.created_at) THEN
      RAISE EXCEPTION 'A donor''s file never changes.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deed_form_files_fixed';
    END IF;
    IF OLD.submission_id IS NOT NULL OR NEW.submission_id IS NULL THEN
      RAISE EXCEPTION 'A donor''s file is joined to its signed form once.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deed_form_files_joined';
    END IF;
    RETURN NEW;
  ELSE
    IF OLD.submission_id IS NOT NULL THEN
      RAISE EXCEPTION 'A file sent with a signed form is kept with it.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deed_form_files_kept';
    END IF;
    RETURN OLD;
  END IF;
END
$$;

CREATE TRIGGER deed_form_files_check BEFORE INSERT OR UPDATE OR DELETE ON public.deed_form_files
  FOR EACH ROW EXECUTE FUNCTION public.deed_form_files_check();
ALTER TABLE public.deed_form_files ENABLE ALWAYS TRIGGER deed_form_files_check;

-- 2. deed_form_file_events: what happened to a donor's file's copy,
--    append-only, the same kinds and columns as site_logo_events (0137), so
--    the purge reads one log across every kind of file.
CREATE TABLE public.deed_form_file_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT deed_form_file_events_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kind text NOT NULL CONSTRAINT deed_form_file_events_kind
    CHECK (kind IN ('placing', 'attached', 'removed')),
  -- No foreign key: an expired file's row is gone, and the log outlives it.
  file_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT deed_form_file_events_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT deed_form_file_events_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 1099511627776),
  actor text NOT NULL CONSTRAINT deed_form_file_events_actor_format
    CHECK (actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  copy_mtime_ns bigint CONSTRAINT deed_form_file_events_copy_mtime
    CHECK (copy_mtime_ns IS NULL OR (kind = 'removed' AND copy_mtime_ns >= 0)),
  touch_failed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX deed_form_file_events_content
  ON public.deed_form_file_events (organization_id, sha256, occurred_at);

CREATE TRIGGER deed_form_file_events_stamp BEFORE INSERT ON public.deed_form_file_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_file_events_stamp();
CREATE TRIGGER deed_form_file_events_append_only BEFORE UPDATE OR DELETE
  ON public.deed_form_file_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER deed_form_file_events_no_truncate BEFORE TRUNCATE ON public.deed_form_file_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.deed_form_file_events ENABLE ALWAYS TRIGGER deed_form_file_events_stamp;
ALTER TABLE public.deed_form_file_events ENABLE ALWAYS TRIGGER deed_form_file_events_append_only;
ALTER TABLE public.deed_form_file_events ENABLE ALWAYS TRIGGER deed_form_file_events_no_truncate;

-- 3. The file jobs read donors' files too: quotas, the scan queue and the
--    purge. Every kind of file on main before this file is written out
--    again, whole (0137's list and EAD originals in the store, 0201).
CREATE OR REPLACE VIEW public.stored_contents AS
  SELECT organization_id, sha256, byte_size FROM public.stored_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.accession_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.site_logos
  UNION ALL
  SELECT organization_id, sha256, byte_size::bigint FROM public.ead_imports WHERE in_store
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.deed_form_files;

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
  FROM public.deed_form_file_events;

-- 4. A content a donor's file names is kept (0049 section 4).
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
      OR EXISTS (SELECT 1 FROM public.file_scans s
                 WHERE s.organization_id = organization AND s.sha256 = content
                   AND s.state = 'infected')
$$;
