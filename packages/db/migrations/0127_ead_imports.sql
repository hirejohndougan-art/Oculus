-- EAD imports (T-059c2, D-107, D-142). Built as 0077 and renumbered 0127 in
-- the Stage 2 review (main had passed 0077 by then).
--
-- ead_imports: one row per confirmed import of an EAD file: the file's own
-- identifier (EAD 2002 `eadid`, EAD3 `recordid`), its SHA-256, size and
-- name as uploaded, the original bytes (D-107: the original is kept, so
-- nothing in it is lost), how many units were made, the top unit, who and
-- when, and whether it was imported again on purpose as a new copy.
--
-- The original is kept here, not in the files store: stored files belong to
-- digital assets (0038), which can be published and shared, and the file
-- holds what EAD marked staff-only. Nothing serves these bytes yet (T-059c3
-- offers them to staff as a download only, never inline). The public
-- reader has no privilege on this table (roles.ts grants it nothing here).
--
-- Separation (D-019, D-060): keyed (organization_id, id); the top unit by a
-- composite foreign key to the organization's own records. Deleting that
-- unit later leaves the import's row with no top unit (SET NULL on the
-- record column only, PostgreSQL 15). Rows never change otherwise: the
-- writer may only INSERT (roles.ts), and the trigger refuses any other
-- change, DELETE and TRUNCATE included.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.ead_imports (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT ead_imports_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  -- The file's eadid / recordid, if it has one (one line, as core reads it).
  file_id text CONSTRAINT ead_imports_file_id_shape
    CHECK (file_id IS NULL OR (char_length(file_id) BETWEEN 1 AND 1000 AND file_id !~ '[\x01-\x1f\x7f]')),
  sha256 text NOT NULL CONSTRAINT ead_imports_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  byte_size integer NOT NULL CONSTRAINT ead_imports_byte_size_range
    CHECK (byte_size >= 1 AND byte_size <= 52428800),
  content bytea NOT NULL,
  -- core cleanFileName, as stored_files (0038).
  original_name text NOT NULL CONSTRAINT ead_imports_original_name_format
    CHECK (char_length(original_name) BETWEEN 1 AND 255
      AND original_name !~ '[\x01-\x1f\x7f-\x9f­؜᠎​-‏ -‮⁠-⁩﻿￹-￻/\\]'),
  unit_count integer NOT NULL CONSTRAINT ead_imports_unit_count_range CHECK (unit_count >= 1),
  top_record_id uuid,
  -- The units EAD marked staff-only (audience="internal"), or under one:
  -- their titles, identifiers, names and links sit in the template's usual
  -- fields (D-141), so the mark is kept here for the admin and the publish
  -- check (S-096). IDs only, no foreign key: a deleted unit's ID stays.
  staff_only_record_ids uuid[] NOT NULL DEFAULT '{}'
    CONSTRAINT ead_imports_staff_only_shape
    CHECK (array_position(staff_only_record_ids, NULL) IS NULL
      AND cardinality(staff_only_record_ids) <= unit_count),
  as_copy boolean NOT NULL,
  created_by text NOT NULL CONSTRAINT ead_imports_created_by_format
    CHECK (created_by ~ '^(user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|system:[a-z][a-z0-9_-]{0,63})$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT ead_imports_content_size CHECK (octet_length(content) = byte_size),
  CONSTRAINT ead_imports_top_record FOREIGN KEY (organization_id, top_record_id)
    REFERENCES public.records (organization_id, id) ON DELETE SET NULL (top_record_id)
);

-- "Imported before?" is asked by content.
CREATE INDEX ead_imports_content ON public.ead_imports (organization_id, sha256);

CREATE FUNCTION public.ead_imports_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.created_at < now() OR NEW.created_at > clock_timestamp() THEN
    RAISE EXCEPTION 'An import is recorded when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_now';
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
  RETURN NEW;
END
$$;

CREATE TRIGGER ead_imports_check_new BEFORE INSERT ON public.ead_imports
  FOR EACH ROW EXECUTE FUNCTION public.ead_imports_check_new();

-- Only the foreign key's SET NULL may change a row: the top unit, to NULL.
CREATE FUNCTION public.ead_imports_fixed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.top_record_id IS NULL AND OLD.top_record_id IS NOT NULL
       AND (to_jsonb(NEW) - 'top_record_id') = (to_jsonb(OLD) - 'top_record_id') THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'A recorded import is never changed or removed.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_fixed';
END
$$;

CREATE TRIGGER ead_imports_fixed BEFORE UPDATE OR DELETE ON public.ead_imports
  FOR EACH ROW EXECUTE FUNCTION public.ead_imports_fixed();
CREATE TRIGGER ead_imports_no_truncate BEFORE TRUNCATE ON public.ead_imports
  FOR EACH STATEMENT EXECUTE FUNCTION public.ead_imports_fixed();

ALTER TABLE public.ead_imports ENABLE ALWAYS TRIGGER ead_imports_check_new;
ALTER TABLE public.ead_imports ENABLE ALWAYS TRIGGER ead_imports_fixed;
ALTER TABLE public.ead_imports ENABLE ALWAYS TRIGGER ead_imports_no_truncate;
