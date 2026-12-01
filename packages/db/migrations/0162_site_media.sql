-- A site's own media (T-088e1, D-171): images for its pages, such as
-- banners, kept apart from the catalog's files. Numbered 0162, reserved in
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

-- 3. The file jobs' views and checks, rebuilt from every kind of file that
--    exists (D-171). Until now each migration adding a kind of file wrote
--    out the whole list again (0075, 0081, and on other branches 0090 and
--    0097), so the last to run decided the list and could leave out a kind
--    another branch added: the purge would then free files still in use.
--    rebuild_stored_content_views() knows every kind built so far and
--    includes each whose table exists, so it can be run again by any later
--    migration that adds one (add it to the list there) or by one merged
--    in a different order. Only its owner can make it change anything.
CREATE FUNCTION public.rebuild_stored_content_views() RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  -- table, its event log (NULL: none), the condition a row is held under (NULL: always),
  -- and whether it joins the one-size rule.
  kinds CONSTANT text[][] := ARRAY[
    ['stored_files', 'stored_file_events', NULL, 'yes'],
    ['accession_files', 'accession_file_events', NULL, 'yes'],
    ['site_logos', 'site_logo_events', NULL, 'yes'],
    ['deed_form_files', 'deed_form_file_events', NULL, 'yes'],
    ['ead_imports', NULL, 'in_store', 'no'],
    ['site_media', 'site_media_events', NULL, 'yes']
  ];
  i integer;
  tbl text;
  events text;
  held text;
  contents text[] := '{}';
  logs text[] := '{}';
  kept text[] := '{}';
  sizes text[] := '{}';
BEGIN
  FOR i IN 1 .. array_length(kinds, 1) LOOP
    tbl := kinds[i][1];
    events := kinds[i][2];
    held := kinds[i][3];
    CONTINUE WHEN to_regclass('public.' || tbl) IS NULL;
    -- A held-under column that isn't there yet means the kind isn't stored yet.
    CONTINUE WHEN held IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_attribute a
      WHERE a.attrelid = to_regclass('public.' || tbl) AND a.attname = held
        AND NOT a.attisdropped);
    contents := contents || format(
      'SELECT organization_id, sha256, byte_size::bigint AS byte_size FROM public.%I%s',
      tbl, CASE WHEN held IS NULL THEN '' ELSE format(' WHERE %I', held) END);
    IF events IS NOT NULL AND to_regclass('public.' || events) IS NOT NULL THEN
      logs := logs || format(
        'SELECT organization_id, id, kind, sha256, byte_size, occurred_at, copy_mtime_ns, '
        'touch_failed FROM public.%I', events);
    END IF;
    kept := kept || format(
      'EXISTS (SELECT 1 FROM public.%I k WHERE k.organization_id = $1 AND k.sha256 = $2%s)',
      tbl, CASE WHEN held IS NULL THEN '' ELSE format(' AND k.%I', held) END);
    IF kinds[i][4] = 'yes' THEN
      sizes := sizes || format(
        'NOT EXISTS (SELECT 1 FROM public.%I k WHERE k.organization_id = $1 '
        'AND k.sha256 = $2 AND k.byte_size <> $3)', tbl);
    END IF;
  END LOOP;
  EXECUTE 'CREATE OR REPLACE VIEW public.stored_contents AS '
    || array_to_string(contents, ' UNION ALL ');
  EXECUTE 'CREATE OR REPLACE VIEW public.stored_content_events AS '
    || array_to_string(logs, ' UNION ALL ');
  EXECUTE 'CREATE OR REPLACE FUNCTION public.stored_content_kept(organization uuid, '
    || 'content text) RETURNS boolean LANGUAGE sql STABLE '
    || 'SET search_path = pg_catalog, pg_temp AS $f$ SELECT '
    || array_to_string(kept, ' OR ')
    || ' OR EXISTS (SELECT 1 FROM public.file_scans s WHERE s.organization_id = $1 '
    || 'AND s.sha256 = $2 AND s.state = ''infected'') $f$';
  EXECUTE 'CREATE OR REPLACE FUNCTION public.stored_content_same_size(organization uuid, '
    || 'content text, bytes bigint) RETURNS boolean LANGUAGE sql STABLE '
    || 'SET search_path = pg_catalog, pg_temp AS $f$ SELECT '
    || array_to_string(sizes, ' AND ') || ' $f$';
END
$$;

-- No REVOKE: it isn't SECURITY DEFINER, so anyone but the owner calling it
-- fails to replace the owner's views and functions, and a REVOKE would be one
-- more for backups to carry.

SELECT public.rebuild_stored_content_views();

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
