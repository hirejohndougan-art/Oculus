-- Consultation letters and files (T-171d2; D-635, as 0593 did for messages'
-- files, D-610). Numbered above every number on main and on the held
-- branches (T-116's 0626).
--
-- A letter sent to a consulting party, its proof of receipt, an answer or
-- meeting notes, kept with one consultation of a summary or inventory
-- (0625). It is the organization's content-addressed copy under
-- OCULUS_FILES_DIR like any other (M-002, D-086): counted in its quota,
-- scanned for viruses (S-040), checked by the fixity pass (T-144b2) and
-- freed only by the purge (S-052). STAFF ONLY: listed and read with
-- `nagpra.view`, added and taken off with `nagpra.edit`, both for the
-- site's whole catalog (the service checks); never a record's file, never
-- public. The public reader has no privilege on these tables.
--
-- 1. nagpra_consultation_files: any number per consultation (the service
--    caps it), the same content once per consultation, its type by its
--    bytes and the type the browser claimed, the name it came with (shown
--    as text only). It never changes; taking it off deletes the row (the
--    service logs `removed` first, so the purge can free the copy). A
--    consultation is never deleted (0625), so no row goes without a log.
CREATE TABLE public.nagpra_consultation_files (
  organization_id uuid NOT NULL,
  id uuid NOT NULL CONSTRAINT nagpra_consultation_files_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  consultation_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT nagpra_consultation_files_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT nagpra_consultation_files_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 1099511627776),
  media_type text NOT NULL CONSTRAINT nagpra_consultation_files_media_type_format
    CHECK (media_type ~ '^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$'),
  claimed_type text CONSTRAINT nagpra_consultation_files_claimed_type_format
    CHECK (claimed_type ~ '^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$'),
  original_name text NOT NULL CONSTRAINT nagpra_consultation_files_original_name
    CHECK (char_length(original_name) BETWEEN 1 AND 255
      AND original_name !~ '[\x01-\x1f\x7f-\x9f/\\]'),
  added_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT nagpra_consultation_files_once UNIQUE (organization_id, consultation_id, sha256),
  CONSTRAINT nagpra_consultation_files_consultation FOREIGN KEY (organization_id, consultation_id)
    REFERENCES public.nagpra_consultations (organization_id, id)
);

CREATE INDEX nagpra_consultation_files_content
  ON public.nagpra_consultation_files (organization_id, sha256);

-- 2. nagpra_consultation_file_events: what happened to a file's copy,
--    append-only, the same kinds and columns as 0593's, for the purge.
CREATE TABLE public.nagpra_consultation_file_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT nagpra_consultation_file_events_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kind text NOT NULL CONSTRAINT nagpra_consultation_file_events_kind
    CHECK (kind IN ('placing', 'attached', 'removed')),
  -- No foreign keys: a removed file's row is gone, and the log outlives it.
  file_id uuid NOT NULL,
  consultation_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT nagpra_consultation_file_events_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT nagpra_consultation_file_events_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 1099511627776),
  actor text NOT NULL CONSTRAINT nagpra_consultation_file_events_actor_format
    CHECK (actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  copy_mtime_ns bigint CONSTRAINT nagpra_consultation_file_events_copy_mtime
    CHECK (copy_mtime_ns IS NULL OR (kind = 'removed' AND copy_mtime_ns >= 0)),
  touch_failed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX nagpra_consultation_file_events_content
  ON public.nagpra_consultation_file_events (organization_id, sha256, occurred_at);

CREATE TRIGGER nagpra_consultation_file_events_stamp
  BEFORE INSERT ON public.nagpra_consultation_file_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_file_events_stamp();
CREATE TRIGGER nagpra_consultation_file_events_append_only
  BEFORE UPDATE OR DELETE ON public.nagpra_consultation_file_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER nagpra_consultation_file_events_no_truncate
  BEFORE TRUNCATE ON public.nagpra_consultation_file_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.nagpra_consultation_file_events
  ENABLE ALWAYS TRIGGER nagpra_consultation_file_events_stamp;
ALTER TABLE public.nagpra_consultation_file_events
  ENABLE ALWAYS TRIGGER nagpra_consultation_file_events_append_only;
ALTER TABLE public.nagpra_consultation_file_events
  ENABLE ALWAYS TRIGGER nagpra_consultation_file_events_no_truncate;

-- 3. A file row: the same size as every other holder of its content, its
--    time the database's clock, and never changed in place.
CREATE FUNCTION public.nagpra_consultation_files_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A consultation file never changes.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'nagpra_consultation_files_fixed';
  END IF;
  IF NOT public.stored_content_same_size(NEW.organization_id, NEW.sha256, NEW.byte_size) THEN
    RAISE EXCEPTION 'One content has one size.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'nagpra_consultation_files_same_size';
  END IF;
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER nagpra_consultation_files_check
  BEFORE INSERT OR UPDATE ON public.nagpra_consultation_files
  FOR EACH ROW EXECUTE FUNCTION public.nagpra_consultation_files_check();
ALTER TABLE public.nagpra_consultation_files
  ENABLE ALWAYS TRIGGER nagpra_consultation_files_check;

-- The document's log takes the new changes.
ALTER TABLE public.nagpra_document_events
  DROP CONSTRAINT nagpra_document_events_action_check;
ALTER TABLE public.nagpra_document_events
  ADD CONSTRAINT nagpra_document_events_action_check CHECK (action IN (
    'created', 'changed', 'item_added', 'item_changed', 'item_removed',
    'extension_requested', 'extension_decided',
    'party_added', 'party_changed', 'party_removed',
    'consultation_recorded', 'consultation_changed',
    'consultation_file_added', 'consultation_file_removed'));

-- 4. The file jobs' views and checks, with consultation files beside the
--    other kinds: every kind written out again, whole, as 0593 did (D-171's
--    note). Kept in step with api/stored-content-kinds.test.ts.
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
  SELECT organization_id, sha256, byte_size FROM public.preservation_copies
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.item_message_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.nagpra_consultation_files;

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
  FROM public.preservation_copy_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.item_message_file_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.nagpra_consultation_file_events;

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
      OR EXISTS (SELECT 1 FROM public.item_message_files i
                 WHERE i.organization_id = organization AND i.sha256 = content)
      OR EXISTS (SELECT 1 FROM public.nagpra_consultation_files n
                 WHERE n.organization_id = organization AND n.sha256 = content)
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
     AND NOT EXISTS (SELECT 1 FROM public.item_message_files i
                     WHERE i.organization_id = organization AND i.sha256 = content
                       AND i.byte_size <> bytes)
     AND NOT EXISTS (SELECT 1 FROM public.nagpra_consultation_files n
                     WHERE n.organization_id = organization AND n.sha256 = content
                       AND n.byte_size <> bytes)
$$;

-- 5. The fixity pass checks consultation files too, from when each was
--    kept: 0593's view written out again, whole, with them added. Preservation
--    copies stay beside the view (db file-fixity.ts, D-546).
CREATE OR REPLACE VIEW public.fixity_contents AS
  WITH held AS (
    SELECT organization_id, sha256, byte_size, created_at AS held_at FROM public.stored_files
    UNION ALL
    SELECT organization_id, sha256, byte_size, created_at FROM public.accession_files
    UNION ALL
    -- A logo's or picture's set_at moves when its description changes (no
    -- bytes read): its last attach comes from its own log (second review).
    SELECT l.organization_id, l.sha256, l.byte_size,
           coalesce((SELECT max(e.occurred_at) FROM public.site_logo_events e
                     WHERE e.organization_id = l.organization_id AND e.sha256 = l.sha256
                       AND e.kind = 'attached'), '-infinity'::timestamptz)
    FROM public.site_logos l
    UNION ALL
    SELECT organization_id, sha256, byte_size::bigint, created_at FROM public.ead_imports
    WHERE in_store
    UNION ALL
    SELECT organization_id, sha256, byte_size, created_at FROM public.deed_form_files
    UNION ALL
    SELECT m.organization_id, m.sha256, m.byte_size,
           coalesce((SELECT max(e.occurred_at) FROM public.site_media_events e
                     WHERE e.organization_id = m.organization_id AND e.sha256 = m.sha256
                       AND e.kind = 'attached'), '-infinity'::timestamptz)
    FROM public.site_media m
    UNION ALL
    SELECT organization_id, sha256, byte_size, created_at FROM public.item_message_files
    UNION ALL
    SELECT organization_id, sha256, byte_size, created_at FROM public.nagpra_consultation_files),
  contents AS (
    SELECT organization_id, sha256, max(byte_size) AS byte_size, max(held_at) AS stored_at
    FROM held
    GROUP BY organization_id, sha256)
  SELECT c.organization_id, c.sha256, c.byte_size, c.stored_at,
         CASE WHEN x.checked_at > c.stored_at THEN x.outcome END AS outcome,
         CASE WHEN x.checked_at > c.stored_at THEN x.checked_at END AS checked_at,
         greatest(x.last_ok_at, c.stored_at) AS good_at
  FROM contents c
  LEFT JOIN public.file_fixity x
    ON x.organization_id = c.organization_id AND x.sha256 = c.sha256 AND x.location = 'primary';
