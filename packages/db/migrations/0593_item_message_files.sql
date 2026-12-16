-- A photo or document sent with a message from the public (T-196c2, D-610;
-- migration number given by John's chat, 2026-12-15 18:25 CT, in place of
-- 0578, which main had passed). Numbered after 0544 and 0574, so it writes
-- out again, whole, every view and check the file jobs read, and 0544's
-- `fixity_contents` (D-171's note; api/stored-content-kinds.test.ts).
--
-- A visitor's file is the organization's content-addressed copy under
-- OCULUS_FILES_DIR like any other (M-002, D-086): counted in its quota,
-- scanned for viruses (S-040), checked by the fixity pass (T-144b2) and
-- freed only by the purge (S-052). It is STAFF ONLY: shown and downloaded
-- only on the Item messages screen, never a record file, never public; the
-- public reader has no privilege on these tables.
--
-- 1. item_message_files: at most one file per message (the form takes one),
--    a photo (JPEG, PNG, WebP, GIF), a PDF or plain text, by its bytes, at
--    most 10 MiB, with the name the visitor's browser gave it (shown as
--    text only). It never changes; it goes when its message is deleted (the
--    service logs `removed` first, so the purge can free the copy), and with
--    its message when the record itself is deleted (ON DELETE CASCADE: no
--    log line then, so that copy stays until a later purge finds no holder
--    and a removal; it is never freed while held).
CREATE TABLE public.item_message_files (
  organization_id uuid NOT NULL,
  message_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT item_message_files_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT item_message_files_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 10485760),
  media_type text NOT NULL CONSTRAINT item_message_files_media_type
    CHECK (media_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif',
                          'application/pdf', 'text/plain')),
  original_name text NOT NULL CONSTRAINT item_message_files_original_name
    CHECK (char_length(original_name) BETWEEN 1 AND 255
      AND original_name !~ '[\x01-\x1f\x7f-\x9f/\\]'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, message_id),
  CONSTRAINT item_message_files_message FOREIGN KEY (organization_id, message_id)
    REFERENCES public.item_messages (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX item_message_files_content ON public.item_message_files (organization_id, sha256);

-- 2. item_message_file_events: what happened to a file's copy, append-only,
--    the same kinds and columns as site_media_events (0232), for the purge.
CREATE TABLE public.item_message_file_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT item_message_file_events_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kind text NOT NULL CONSTRAINT item_message_file_events_kind
    CHECK (kind IN ('placing', 'attached', 'removed')),
  -- No foreign keys: a removed file's row is gone, and the log outlives it.
  message_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT item_message_file_events_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT item_message_file_events_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 1099511627776),
  actor text NOT NULL CONSTRAINT item_message_file_events_actor_format
    CHECK (actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  copy_mtime_ns bigint CONSTRAINT item_message_file_events_copy_mtime
    CHECK (copy_mtime_ns IS NULL OR (kind = 'removed' AND copy_mtime_ns >= 0)),
  touch_failed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX item_message_file_events_content
  ON public.item_message_file_events (organization_id, sha256, occurred_at);

CREATE TRIGGER item_message_file_events_stamp BEFORE INSERT ON public.item_message_file_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_file_events_stamp();
CREATE TRIGGER item_message_file_events_append_only
  BEFORE UPDATE OR DELETE ON public.item_message_file_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER item_message_file_events_no_truncate
  BEFORE TRUNCATE ON public.item_message_file_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.item_message_file_events ENABLE ALWAYS TRIGGER item_message_file_events_stamp;
ALTER TABLE public.item_message_file_events
  ENABLE ALWAYS TRIGGER item_message_file_events_append_only;
ALTER TABLE public.item_message_file_events
  ENABLE ALWAYS TRIGGER item_message_file_events_no_truncate;

-- 3. A file row: the same size as every other holder of its content, its
--    time the database's clock, and never changed in place.
CREATE FUNCTION public.item_message_files_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A file sent with a message never changes.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'item_message_files_fixed';
  END IF;
  IF NOT public.stored_content_same_size(NEW.organization_id, NEW.sha256, NEW.byte_size) THEN
    RAISE EXCEPTION 'One content has one size.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'item_message_files_same_size';
  END IF;
  NEW.created_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER item_message_files_check BEFORE INSERT OR UPDATE ON public.item_message_files
  FOR EACH ROW EXECUTE FUNCTION public.item_message_files_check();
ALTER TABLE public.item_message_files ENABLE ALWAYS TRIGGER item_message_files_check;

-- 4. The file jobs' views and checks, with visitors' files beside the other
--    kinds: every kind written out again, whole, as 0574 did (D-171's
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
  SELECT organization_id, sha256, byte_size FROM public.item_message_files;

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
  FROM public.item_message_file_events;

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
$$;

-- 5. The fixity pass checks visitors' files too, from when each was sent:
--    0544's view written out again, whole, with them added. Preservation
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
    SELECT organization_id, sha256, byte_size, created_at FROM public.item_message_files),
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
