-- An EAD import's original, removed by a system manager (S-097c, D-142's
-- amendment). Built as 0149; numbered 0208, as reserved for MT1 in
-- docs/SPRINT.md, after S-074's 0200 (the scan columns), S-075's 0201
-- (`in_store`: the original also kept in the files store) and the deed
-- chain's 0203 to 0207. The import's row stays, with everything it
-- recorded (the file's identifier, SHA-256, size and name, the units, the
-- scan, who and when): only the bytes go, and the row says who removed
-- them, when and why. A removed original is never put back (import the
-- file again as a new copy).
--
-- An original also kept in the files store (0201) stops being the import's
-- when it is removed: `in_store` goes to false in the same change, so the
-- file jobs' views and checks (`stored_contents`, `stored_content_kept`,
-- which read `ead_imports WHERE in_store`) stop counting and keeping its
-- content, and the removal is logged in `ead_import_events` with the copy's
-- time (the service's step), so the purge (S-052) frees the copy once
-- nothing else holds that content. Originals had no log until now (an
-- import's row was never changed); this log holds only removals.
--
-- The writer gains UPDATE on ead_imports and INSERT on the log (roles.ts);
-- the trigger lets an UPDATE through only as this removal, or as the
-- foreign key's SET NULL of the top unit, as before (0127). Everything else
-- stays refused, DELETE and TRUNCATE included.

ALTER TABLE public.ead_imports
  ALTER COLUMN content DROP NOT NULL,
  ADD COLUMN content_removed_at timestamptz,
  ADD COLUMN content_removed_by text CONSTRAINT ead_imports_content_removed_by_format
    CHECK (content_removed_by IS NULL OR content_removed_by ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  ADD COLUMN content_removal_reason text CONSTRAINT ead_imports_content_removal_reason_shape
    CHECK (content_removal_reason IS NULL OR (char_length(content_removal_reason) BETWEEN 1 AND 2000)),
  DROP CONSTRAINT ead_imports_content_size,
  ADD CONSTRAINT ead_imports_content_size
    CHECK (content IS NULL OR octet_length(content) = byte_size),
  -- The bytes are there, or the row says who removed them and when.
  ADD CONSTRAINT ead_imports_content_removed CHECK (
    (content IS NULL) = (content_removed_at IS NOT NULL)
    AND (content_removed_at IS NULL) = (content_removed_by IS NULL)
    AND (content_removed_at IS NOT NULL OR content_removal_reason IS NULL)),
  -- A removed original is in the files store no longer as the import's.
  ADD CONSTRAINT ead_imports_removed_not_in_store CHECK (content IS NOT NULL OR NOT in_store);

-- As 0201 left it, and recorded with its original: it can only be removed afterwards.
CREATE OR REPLACE FUNCTION public.ead_imports_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.created_at < now() OR NEW.created_at > clock_timestamp() THEN
    RAISE EXCEPTION 'An import is recorded when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_now';
  END IF;
  IF NEW.content IS NULL OR NEW.content_removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'An import is recorded with its original file.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_new_content';
  END IF;
  IF NEW.sha256 IS DISTINCT FROM encode(sha256(NEW.content), 'hex') THEN
    RAISE EXCEPTION 'The import''s SHA-256 is not its content''s.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_sha256_content';
  END IF;
  IF NEW.top_record_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.records r
      WHERE r.organization_id = NEW.organization_id AND r.id = NEW.top_record_id
        AND r.kind = 'archival_unit' AND r.parent_id IS NULL) THEN
    RAISE EXCEPTION 'An import''s top unit is a top-level archival unit.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_top_unit';
  END IF;
  IF NEW.in_store
     AND NOT public.stored_content_same_size(NEW.organization_id, NEW.sha256, NEW.byte_size) THEN
    RAISE EXCEPTION 'One content has one size.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_same_size';
  END IF;
  RETURN NEW;
END
$$;

-- Only the foreign key's SET NULL (the top unit, to NULL) or the removal of
-- the original (the bytes to NULL and out of the files store, stamped now,
-- once) may change a row.
CREATE OR REPLACE FUNCTION public.ead_imports_fixed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  removal CONSTANT text[] := ARRAY['content', 'in_store', 'content_removed_at',
                                   'content_removed_by', 'content_removal_reason'];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.top_record_id IS NULL AND OLD.top_record_id IS NOT NULL
       AND (to_jsonb(NEW) - 'top_record_id') = (to_jsonb(OLD) - 'top_record_id') THEN
      RETURN NEW;
    END IF;
    IF OLD.content IS NOT NULL AND NEW.content IS NULL AND NOT NEW.in_store
       AND NEW.content_removed_at >= now() AND NEW.content_removed_at <= clock_timestamp()
       AND NEW.content_removed_by IS NOT NULL
       AND (to_jsonb(NEW) - removal) = (to_jsonb(OLD) - removal) THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'A recorded import is never changed or removed (only its original, once).'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_fixed';
END
$$;

-- What happened to a removed original's copy in the files store: append-only,
-- the same kinds and columns as the other kinds' logs (0137's
-- site_logo_events), so the purge reads one log across every kind of file.
CREATE TABLE public.ead_import_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT ead_import_events_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  kind text NOT NULL CONSTRAINT ead_import_events_kind
    CHECK (kind IN ('placing', 'attached', 'removed')),
  import_id uuid NOT NULL,
  sha256 text NOT NULL CONSTRAINT ead_import_events_sha256_format
    CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size bigint NOT NULL CONSTRAINT ead_import_events_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 1099511627776),
  actor text NOT NULL CONSTRAINT ead_import_events_actor_format
    CHECK (actor ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  copy_mtime_ns bigint CONSTRAINT ead_import_events_copy_mtime
    CHECK (copy_mtime_ns IS NULL OR (kind = 'removed' AND copy_mtime_ns >= 0)),
  touch_failed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id, id),
  CONSTRAINT ead_import_events_import FOREIGN KEY (organization_id, import_id)
    REFERENCES public.ead_imports (organization_id, id)
);

CREATE INDEX ead_import_events_content
  ON public.ead_import_events (organization_id, sha256, occurred_at);

CREATE TRIGGER ead_import_events_stamp BEFORE INSERT ON public.ead_import_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_file_events_stamp();
CREATE TRIGGER ead_import_events_append_only BEFORE UPDATE OR DELETE
  ON public.ead_import_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER ead_import_events_no_truncate BEFORE TRUNCATE ON public.ead_import_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.ead_import_events ENABLE ALWAYS TRIGGER ead_import_events_stamp;
ALTER TABLE public.ead_import_events ENABLE ALWAYS TRIGGER ead_import_events_append_only;
ALTER TABLE public.ead_import_events ENABLE ALWAYS TRIGGER ead_import_events_no_truncate;

-- The file jobs read the new log (D-180): stored_content_events written out
-- whole with every log on main before this file (0137's three and 0206's
-- donors' files) and this one. stored_contents, stored_content_kept and
-- stored_content_same_size are as 0206 left them (they already read
-- `ead_imports WHERE in_store`, which a removal clears). Site media's 0232
-- runs after this file and writes all four again, this log included.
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
  FROM public.ead_import_events;
