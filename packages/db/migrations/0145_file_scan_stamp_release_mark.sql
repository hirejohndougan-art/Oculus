-- The released mark starts empty (S-084, from S-040a's review). Numbered
-- 0145, reserved in docs/SPRINT.md above main's highest and every
-- reservation listed there.
--
-- 0142 added file_scans.released_at: set by the guard when a content is
-- released from quarantine, cleared by it when a scan finds the content
-- clean, and pinned by it on every other UPDATE. An INSERT could still
-- supply it: 0048's file_scans_stamp refuses every other field of a result
-- on a new row but knew nothing of this one. No code names the column on
-- INSERT, and a row marked that way would only be refused reading, never
-- served; the stamp now clears it all the same, so "only the guard sets or
-- clears the mark" holds for new rows too. Otherwise 0048's function
-- unchanged (CREATE OR REPLACE keeps the trigger and its ENABLE ALWAYS).
CREATE OR REPLACE FUNCTION public.file_scans_stamp() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.state NOT IN ('pending', 'unscanned') OR NEW.signature IS NOT NULL
     OR NEW.failure IS NOT NULL OR NEW.scanned_at IS NOT NULL
     OR NEW.quarantined_at IS NOT NULL OR NEW.rescan_requested_at IS NOT NULL
     OR NEW.attempts <> 0 OR NEW.generation <> 0 OR NEW.leased_until IS NOT NULL THEN
    RAISE EXCEPTION 'A scan result starts queued.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'file_scans_start_queued';
  END IF;
  NEW.released_at := NULL;
  NEW.next_attempt_at := clock_timestamp();
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;
