-- A site's logo (T-079c, D-138). Numbered 0137 (built as 0081; renumbered
-- above main's highest at its Stage 2 review, reserved in docs/SPRINT.md),
-- after T-079a's themes (0079) and T-066a's deed scans (0133), whose
-- content views it joins.
--
-- The logo is a file like a digital asset's (M-002, D-086): the bytes are
-- the organization's content-addressed copy under OCULUS_FILES_DIR, counted
-- in its quota, scanned for viruses (S-040) and freed only by the purge
-- (S-052). It belongs to a site, not to a theme (D-132: themes are data
-- only, never files): one logo per site, kept beside the site's theme
-- adjustments (0079), with a required text description (D-027).
--
-- 1. site_logos: the site's one logo. Only a plain raster image a browser
--    shows without running anything (PNG, JPEG, WebP; never SVG), at most
--    2 MiB and 4,000 pixels a side, read from its header when it was set.
--    The description is the logo's alternative text: 1 to 250 characters,
--    no control characters, not only spaces. A new logo replaces the row
--    (the service deletes the old one and inserts the new, each logged).
CREATE TABLE public.site_logos (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  -- Its own ID, as a file's: the old logo's log lines name the one they were.
  id uuid NOT NULL CONSTRAINT site_logos_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  sha256 text NOT NULL CONSTRAINT site_logos_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT site_logos_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 2097152),
  media_type text NOT NULL CONSTRAINT site_logos_media_type
    CHECK (media_type IN ('image/png', 'image/jpeg', 'image/webp')),
  width integer NOT NULL CONSTRAINT site_logos_width CHECK (width BETWEEN 1 AND 4000),
  height integer NOT NULL CONSTRAINT site_logos_height CHECK (height BETWEEN 1 AND 4000),
  description text NOT NULL CONSTRAINT site_logos_description
    CHECK (char_length(description) BETWEEN 1 AND 250
      -- No controls, line or paragraph separators, or bidirectional and
      -- zero-width format characters (it becomes public alternative text).
      AND description !~ '[\x01-\x1f\x7f-\x9f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]'
      AND btrim(description) <> ''),
  set_by text NOT NULL CONSTRAINT site_logos_set_by_format
    CHECK (set_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- Goes up by one each time the description changes (the bytes can't). A
  -- new logo starts above every version a logo of this site ever had (the
  -- removals in site_logo_events keep them), so a version read from one
  -- image never matches another's (Stage 2 review).
  version integer NOT NULL DEFAULT 1 CONSTRAINT site_logos_version CHECK (version >= 1),
  PRIMARY KEY (organization_id, site_id),
  CONSTRAINT site_logos_id_unique UNIQUE (organization_id, id),
  CONSTRAINT site_logos_site FOREIGN KEY (organization_id, site_id)
    REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_logos_content ON public.site_logos (organization_id, sha256);

-- One content has one size across every kind of file (0133's rule, now
-- with logos), checked for every writer, in replica mode too.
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
$$;

-- A logo row: the same size as every other holder of its content, and only
-- its description (and version, by one) may change; who and when change with it.
CREATE FUNCTION public.site_logos_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <= COALESCE((SELECT max(e.logo_version) FROM public.site_logo_events e
                                WHERE e.organization_id = NEW.organization_id
                                  AND e.site_id = NEW.site_id AND e.kind = 'removed'), 0) THEN
      RAISE EXCEPTION 'A new logo starts above every version the site''s logos have had.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_logos_first_version';
    END IF;
    IF NOT public.stored_content_same_size(NEW.organization_id, NEW.sha256, NEW.byte_size) THEN
      RAISE EXCEPTION 'One content has one size.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_logos_same_size';
    END IF;
  ELSE
    IF NEW.organization_id IS DISTINCT FROM OLD.organization_id
       OR NEW.site_id IS DISTINCT FROM OLD.site_id OR NEW.id IS DISTINCT FROM OLD.id
       OR NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
       OR NEW.media_type IS DISTINCT FROM OLD.media_type OR NEW.width IS DISTINCT FROM OLD.width
       OR NEW.height IS DISTINCT FROM OLD.height THEN
      RAISE EXCEPTION 'A logo''s image never changes in place: set a new one.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_logos_fixed_image';
    END IF;
    IF NEW.version IS DISTINCT FROM OLD.version + 1 THEN
      RAISE EXCEPTION 'A logo''s change is its next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_logos_next_version';
    END IF;
    NEW.set_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_logos_check BEFORE INSERT OR UPDATE ON public.site_logos
  FOR EACH ROW EXECUTE FUNCTION public.site_logos_check();
ALTER TABLE public.site_logos ENABLE ALWAYS TRIGGER site_logos_check;

-- 2. site_logo_events: what happened to a logo's copy, append-only, the same
--    kinds and columns as stored_file_events (0039, 0049) and
--    accession_file_events (0133): `placing` committed before a copy is
--    placed, `attached` with the row, `removed` (replaced or taken off) with
--    the copy's time, so the purge reads one log across every kind of file.
CREATE TABLE public.site_logo_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT site_logo_events_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kind text NOT NULL CONSTRAINT site_logo_events_kind
    CHECK (kind IN ('placing', 'attached', 'removed')),
  -- No foreign keys: a replaced logo's row is gone, and the log outlives it.
  logo_id uuid NOT NULL,
  site_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT site_logo_events_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT site_logo_events_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 1099511627776),
  actor text NOT NULL CONSTRAINT site_logo_events_actor_format
    CHECK (actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  copy_mtime_ns bigint CONSTRAINT site_logo_events_copy_mtime
    CHECK (copy_mtime_ns IS NULL OR (kind = 'removed' AND copy_mtime_ns >= 0)),
  touch_failed boolean NOT NULL DEFAULT false,
  -- A removal keeps the version the logo had reached: the next logo starts above it.
  logo_version integer CONSTRAINT site_logo_events_logo_version
    CHECK ((kind = 'removed' AND logo_version IS NOT NULL AND logo_version >= 1)
      OR (kind <> 'removed' AND logo_version IS NULL)),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX site_logo_events_content ON public.site_logo_events (organization_id, sha256, occurred_at);
CREATE INDEX site_logo_events_site ON public.site_logo_events (organization_id, site_id, occurred_at);

CREATE TRIGGER site_logo_events_stamp BEFORE INSERT ON public.site_logo_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_file_events_stamp();
CREATE TRIGGER site_logo_events_append_only BEFORE UPDATE OR DELETE ON public.site_logo_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER site_logo_events_no_truncate BEFORE TRUNCATE ON public.site_logo_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.site_logo_events ENABLE ALWAYS TRIGGER site_logo_events_stamp;
ALTER TABLE public.site_logo_events ENABLE ALWAYS TRIGGER site_logo_events_append_only;
ALTER TABLE public.site_logo_events ENABLE ALWAYS TRIGGER site_logo_events_no_truncate;

-- 3. The file jobs read logos too: quotas, the scan queue and the purge (0133's views).
CREATE OR REPLACE VIEW public.stored_contents AS
  SELECT organization_id, sha256, byte_size FROM public.stored_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.accession_files
  UNION ALL
  SELECT organization_id, sha256, byte_size FROM public.site_logos;

CREATE OR REPLACE VIEW public.stored_content_events AS
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.stored_file_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.accession_file_events
  UNION ALL
  SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, touch_failed
  FROM public.site_logo_events;

-- 4. A content a logo names is kept (0049 section 4).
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
      OR EXISTS (SELECT 1 FROM public.file_scans s
                 WHERE s.organization_id = organization AND s.sha256 = content
                   AND s.state = 'infected')
$$;
