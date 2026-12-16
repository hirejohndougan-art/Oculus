-- Migration 0621 (built as 0618; renumbered by train-M3-23, as main holds
-- 0618_transcription_seals). Volunteer transcription: the delete guard no longer trusts a trigger's
-- nesting (found by R1's review of S-507, 2026-12-16; amends 0590, D-562).
--
-- 0590 let any delete through when it ran inside another trigger
-- (`pg_trigger_depth() > 1`), meaning the foreign keys' cascade from a
-- deleted record or file. But the writer may make temporary tables, and
-- triggers on them with functions in pg_temp, so it could delete any send
-- (pending or approved) from a trigger of its own. A send now goes only
-- when rejected more than 90 days ago (the purge), or when its record or
-- its file is already gone: the cascade runs after the record's or file's
-- own row is deleted, so the row it points to can't be seen any more.

CREATE OR REPLACE FUNCTION public.transcriptions_check_delete() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (OLD.state = 'rejected' AND OLD.reviewed_at < clock_timestamp() - interval '90 days')
     OR NOT EXISTS (
       SELECT 1 FROM public.records r
       WHERE r.organization_id = OLD.organization_id AND r.id = OLD.record_id)
     OR NOT EXISTS (
       SELECT 1 FROM public.stored_files f
       WHERE f.organization_id = OLD.organization_id AND f.id = OLD.file_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Transcriptions are kept with their record and file.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'transcriptions_kept';
END
$$;
