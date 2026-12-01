-- An EAD import's original, removed by a system manager (S-097c, D-142's
-- amendment). The import's row stays, with everything it recorded (the
-- file's identifier, SHA-256, size and name, the units, who and when): only
-- the bytes go, and the row says who removed them, when and why. A removed
-- original is never put back (import the file again as a new copy).
--
-- The writer gains UPDATE on the table (roles.ts); the trigger lets an
-- UPDATE through only as this removal, or as the foreign key's SET NULL of
-- the top unit, as before (0127). Everything else stays refused, DELETE and
-- TRUNCATE included.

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
    AND (content_removed_at IS NOT NULL OR content_removal_reason IS NULL));

CREATE OR REPLACE FUNCTION public.ead_imports_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.created_at < now() OR NEW.created_at > clock_timestamp() THEN
    RAISE EXCEPTION 'An import is recorded when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'ead_imports_now';
  END IF;
  -- Recorded with its original; it can only be removed afterwards.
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
  RETURN NEW;
END
$$;

-- Only the foreign key's SET NULL (the top unit, to NULL) or the removal of
-- the original (the bytes to NULL, stamped now, once) may change a row.
CREATE OR REPLACE FUNCTION public.ead_imports_fixed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  removal CONSTANT text[] := ARRAY['content', 'content_removed_at', 'content_removed_by',
                                   'content_removal_reason'];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.top_record_id IS NULL AND OLD.top_record_id IS NOT NULL
       AND (to_jsonb(NEW) - 'top_record_id') = (to_jsonb(OLD) - 'top_record_id') THEN
      RETURN NEW;
    END IF;
    IF OLD.content IS NOT NULL AND NEW.content IS NULL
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
