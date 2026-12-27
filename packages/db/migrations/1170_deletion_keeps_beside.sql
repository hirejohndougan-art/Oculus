-- What is kept beside a record comes back with it (S-1431, D-1170; widens
-- 1000). A deletion ended, with the record's row, its own place on the map
-- (0628), what its care needs (0681), its rescue priority (0682), a copy's
-- own details (0819) and a scan's place among its item's scans, and a
-- restore brought back none of them: a record whose place was hidden or
-- blurred was then shown exactly where the place it links to is.
--
-- 1. deletion_record_parts keeps them too, until the record is back or its
--    deletion is final.
-- 2. Only a row as it stands can be kept, as 1000 has it for transcriptions.
-- 3. A saved version of care needs or of a copy's details keeps the time it
--    was saved at when it is one that was kept; any other is dated now.

ALTER TABLE public.deletion_record_parts DROP CONSTRAINT deletion_record_parts_kind_check;
ALTER TABLE public.deletion_record_parts ADD CONSTRAINT deletion_record_parts_kind_check
  CHECK (kind IN ('opening', 'transcription', 'progress',
                  'position', 'care', 'salvage', 'copy', 'scan_place'));

CREATE OR REPLACE FUNCTION public.deletion_parts_true() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  sent public.transcriptions;
  living boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.kind <> 'transcription'
       OR (to_jsonb(NEW) - 'content') IS DISTINCT FROM (to_jsonb(OLD) - 'content')
       OR NEW.content IS DISTINCT FROM (OLD.content || '{"volunteer_email": null}'::jsonb) THEN
      RAISE EXCEPTION 'What a deletion kept never changes, but for an address erased.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deletion_parts_as_kept';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.kind = 'transcription' THEN
    sent := jsonb_populate_record(NULL::public.transcriptions, NEW.content);
    SELECT t IS NOT DISTINCT FROM sent INTO living FROM public.transcriptions t
      WHERE t.organization_id = NEW.organization_id AND t.id = sent.id;
    IF living IS NOT TRUE THEN
      RAISE EXCEPTION 'Only a transcription as it is can be kept for a restore.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deletion_parts_true';
    END IF;
  ELSIF NEW.kind IN ('position', 'care', 'salvage', 'copy', 'scan_place') THEN
    living := CASE NEW.kind
      WHEN 'position' THEN EXISTS (
        SELECT 1 FROM public.record_positions p
        WHERE p.organization_id = NEW.organization_id AND p.record_id = NEW.record_id
          AND to_jsonb(p) = NEW.content)
      WHEN 'care' THEN EXISTS (
        SELECT 1 FROM public.record_care_needs p
        WHERE p.organization_id = NEW.organization_id AND p.record_id = NEW.record_id
          AND p.version = NEW.part AND to_jsonb(p) = NEW.content)
      WHEN 'salvage' THEN EXISTS (
        SELECT 1 FROM public.salvage_priorities p
        WHERE p.organization_id = NEW.organization_id AND p.record_id = NEW.record_id
          AND to_jsonb(p) = NEW.content)
      WHEN 'copy' THEN EXISTS (
        SELECT 1 FROM public.reproduction_details p
        WHERE p.organization_id = NEW.organization_id AND p.record_id = NEW.record_id
          AND p.version = NEW.part AND to_jsonb(p) = NEW.content)
      ELSE EXISTS (
        SELECT 1 FROM public.scan_order p
        WHERE p.organization_id = NEW.organization_id AND p.scan_id = NEW.record_id
          AND to_jsonb(p) = NEW.content)
    END;
    IF living IS NOT TRUE THEN
      RAISE EXCEPTION 'Only what is beside a record as it is can be kept for a restore.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deletion_parts_true';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- 0681's guard, with a kept version put back as it was saved.
CREATE OR REPLACE FUNCTION public.record_care_needs_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.deletion_record_parts k
      WHERE k.organization_id = NEW.organization_id AND k.record_id = NEW.record_id
        AND k.kind = 'care' AND k.part = NEW.version AND k.content = to_jsonb(NEW)) THEN
      NEW.saved_at := clock_timestamp();
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' AND NOT EXISTS (
    SELECT 1 FROM public.records r
    WHERE r.organization_id = OLD.organization_id AND r.id = OLD.record_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'What a record needs is saved as a new version, never changed or deleted.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'record_care_needs_kept';
END
$$;

-- 0819's guard, the same way.
CREATE OR REPLACE FUNCTION public.reproduction_details_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.records r
      WHERE r.organization_id = NEW.organization_id AND r.id = NEW.record_id
        AND r.kind = 'digital_asset') THEN
      RAISE EXCEPTION 'Only a digital asset is a copy.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'reproduction_details_kind';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.deletion_record_parts k
      WHERE k.organization_id = NEW.organization_id AND k.record_id = NEW.record_id
        AND k.kind = 'copy' AND k.part = NEW.version AND k.content = to_jsonb(NEW)) THEN
      NEW.saved_at := clock_timestamp();
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' AND NOT EXISTS (
    SELECT 1 FROM public.records r
    WHERE r.organization_id = OLD.organization_id AND r.id = OLD.record_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'A copy''s own details are saved as a new version, never changed or deleted.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'reproduction_details_kept';
END
$$;
