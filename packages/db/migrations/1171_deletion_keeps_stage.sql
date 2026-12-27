-- A record's work stage comes back with it (S-1430a, D-1173; widens 1170). A
-- deletion took the record out of its stage (0549), and a restore put it back
-- in none, so it fell out of its queue without a word.
--
-- deletion_record_parts keeps the stage too, and only as it stands, as 1170
-- has it for what else is kept beside a record.

ALTER TABLE public.deletion_record_parts DROP CONSTRAINT deletion_record_parts_kind_check;
ALTER TABLE public.deletion_record_parts ADD CONSTRAINT deletion_record_parts_kind_check
  CHECK (kind IN ('opening', 'transcription', 'progress',
                  'position', 'care', 'salvage', 'copy', 'scan_place', 'stage'));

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
  ELSIF NEW.kind IN ('position', 'care', 'salvage', 'copy', 'scan_place', 'stage') THEN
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
      WHEN 'stage' THEN EXISTS (
        SELECT 1 FROM public.record_stages p
        WHERE p.organization_id = NEW.organization_id AND p.record_id = NEW.record_id
          AND to_jsonb(p) = NEW.content)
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
