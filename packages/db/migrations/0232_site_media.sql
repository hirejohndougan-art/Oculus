-- A site's own media (T-088e1, D-171): images for its pages, such as
-- banners, kept apart from the catalog's files. Numbered 0232, reserved in
-- docs/SPRINT.md.
--
-- Like the logo (0081, D-138), each is the organization's content-addressed
-- copy under OCULUS_FILES_DIR (M-002, D-086): counted in its quota, scanned
-- for viruses (S-040) and freed only by the purge (S-052). Only a plain
-- raster image a browser shows without running anything (PNG, JPEG, WebP;
-- never SVG), at most 5 MiB and 8,000 pixels a side, read from its header,
-- with a required text description (D-027). A site holds at most 200 (the
-- service's limit).
--
-- 1. site_media: one row per image. Its image never changes in place (a
--    new image is a new row); its description changes by version.
CREATE TABLE public.site_media (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL CONSTRAINT site_media_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  sha256 text NOT NULL CONSTRAINT site_media_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT site_media_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 5242880),
  media_type text NOT NULL CONSTRAINT site_media_media_type
    CHECK (media_type IN ('image/png', 'image/jpeg', 'image/webp')),
  width integer NOT NULL CONSTRAINT site_media_width CHECK (width BETWEEN 1 AND 8000),
  height integer NOT NULL CONSTRAINT site_media_height CHECK (height BETWEEN 1 AND 8000),
  description text NOT NULL CONSTRAINT site_media_description
    CHECK (char_length(description) BETWEEN 1 AND 250
      AND description !~ '[\x01-\x1f\x7f-\x9f]' AND btrim(description) <> ''),
  set_by text NOT NULL CONSTRAINT site_media_set_by_format
    CHECK (set_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL DEFAULT 1 CONSTRAINT site_media_version CHECK (version >= 1),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT site_media_site FOREIGN KEY (organization_id, site_id)
    REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_media_by_site ON public.site_media (organization_id, site_id, set_at);
CREATE INDEX site_media_content ON public.site_media (organization_id, sha256);

-- 2. site_media_events: what happened to a media copy, append-only, the same
--    kinds and columns as site_logo_events (0081), for the purge.
CREATE TABLE public.site_media_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT site_media_events_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kind text NOT NULL CONSTRAINT site_media_events_kind
    CHECK (kind IN ('placing', 'attached', 'removed')),
  -- No foreign keys: a removed image's row is gone, and the log outlives it.
  media_id uuid NOT NULL,
  site_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT site_media_events_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT site_media_events_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 1099511627776),
  actor text NOT NULL CONSTRAINT site_media_events_actor_format
    CHECK (actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  copy_mtime_ns bigint CONSTRAINT site_media_events_copy_mtime
    CHECK (copy_mtime_ns IS NULL OR (kind = 'removed' AND copy_mtime_ns >= 0)),
  touch_failed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX site_media_events_content
  ON public.site_media_events (organization_id, sha256, occurred_at);
CREATE INDEX site_media_events_site
  ON public.site_media_events (organization_id, site_id, occurred_at);

CREATE TRIGGER site_media_events_stamp BEFORE INSERT ON public.site_media_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_file_events_stamp();
CREATE TRIGGER site_media_events_append_only BEFORE UPDATE OR DELETE ON public.site_media_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER site_media_events_no_truncate BEFORE TRUNCATE ON public.site_media_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.site_media_events ENABLE ALWAYS TRIGGER site_media_events_stamp;
ALTER TABLE public.site_media_events ENABLE ALWAYS TRIGGER site_media_events_append_only;
ALTER TABLE public.site_media_events ENABLE ALWAYS TRIGGER site_media_events_no_truncate;

-- 3. The file jobs' views and checks, with the site's media beside the
--    other kinds of file (0049, 0133, 0137, 0201): every kind written out
--    again, as those files do, EAD originals in the store included (0201,
--    which landed while this was being merged: the file is numbered after
--    it, or 0201 would have left the site's media out and the purge could
--    have freed media still in use). The branch built this as a function,
--    rebuild_stored_content_views(), that wrote the views and checks by
--    EXECUTE from whichever kinds' tables exist; the merge train wrote them
--    out instead (2026-11-30), because the setup check (S-055,
--    first-setup.ts) holds every function in `public` against the text of
--    the migration that makes it and so refused the database after 0232
--    ("not made by Oculus's migrations: function stored_content_kept").
--    A later migration that adds a kind of file writes all of them out
--    again, this one's included (D-171's note).
--    Merge train MT1 (2026-12-01): donors' deed form files (T-067c2c1,
--    0206, D-158) were numbered in MT1's block, below this file, so this
--    file runs after 0206 and its lists are the last word: they name
--    deed_form_files and deed_form_file_events too, or this file would
--    drop them and the purge could free a file sent with a signed deed.
--    The same for S-097c's 0208 (the log of removed EAD originals,
--    ead_import_events): its stored_content_events names it, and so must
--    this file's.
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
  SELECT organization_id, sha256, byte_size FROM public.site_media;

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
  FROM public.site_media_events;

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
$$;

-- 4. A media row: the same size as every other holder of its content, and
--    only its description (and version, by one) may change.
CREATE FUNCTION public.site_media_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'New site media starts at version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_media_first_version';
    END IF;
    IF NOT public.stored_content_same_size(NEW.organization_id, NEW.sha256, NEW.byte_size) THEN
      RAISE EXCEPTION 'One content has one size.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_media_same_size';
    END IF;
  ELSE
    IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
       OR NEW.site_id IS DISTINCT FROM OLD.site_id OR NEW.id IS DISTINCT FROM OLD.id
       OR NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
       OR NEW.media_type IS DISTINCT FROM OLD.media_type OR NEW.width IS DISTINCT FROM OLD.width
       OR NEW.height IS DISTINCT FROM OLD.height THEN
      RAISE EXCEPTION 'Site media never changes in place: add a new image.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_media_fixed_image';
    END IF;
    IF NEW.version IS DISTINCT FROM OLD.version + 1 THEN
      RAISE EXCEPTION 'A change of site media is its next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_media_next_version';
    END IF;
    NEW.set_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_media_check BEFORE INSERT OR UPDATE ON public.site_media
  FOR EACH ROW EXECUTE FUNCTION public.site_media_check();
ALTER TABLE public.site_media ENABLE ALWAYS TRIGGER site_media_check;
