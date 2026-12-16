-- Deletions final for good (S-584, D-589; follows S-556a's 0586).
--
-- Numbered 0616: main's highest is 0591, and SPRINT.md lists numbers up to
-- 0615 as given out (N18 used 0615).
--
-- Until now a deletion could be undone while it was within the install's
-- days (`deletedRecordDays`, 0586), counted afresh at every restore: raising
-- the days brought back deletions made longer ago. From here the hourly
-- cleanup (`npm run db:cleanup`, sessions.ts's runCleanup) marks each
-- deletion past the days as final, one row here per deletion version, and
-- the database refuses a restore of a marked deletion, for every writer
-- ('record_versions_restore_final'), whatever the days say later. This is
-- S-052's mark-then-delete with nothing to delete: history is never removed
-- (D-067), so the deletion version and everything before it stay.
--
-- A row is added only for a deletion that is its record's latest version and
-- older than the days when it is added ('final_deletions_due'); rows are
-- never changed or taken away (append-only, as 0039's tables). A record
-- deleted, restored and deleted again has one row per deletion, and only its
-- latest can be marked.

CREATE TABLE public.final_deletions (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  deletion_version integer NOT NULL,
  marked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id, deletion_version)
  -- No foreign key to record_versions: final_deletions_check already admits
  -- only the record's latest version, a deletion, and a reference would make
  -- TRUNCATE of record_versions fail on the key before its append-only
  -- trigger can refuse it (record-versions.test; train-M3-20).
);

-- Marked only when due: the deletion is the record's latest version and
-- older than the days now.
CREATE FUNCTION public.final_deletions_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  last_version integer;
  last_action text;
  last_at timestamptz;
BEGIN
  -- A mark and a restore of the same record take turns (and see each
  -- other's work), so a restore and a mark never both commit.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('final_deletion:' || NEW.organization_id::text || ':' || NEW.record_id::text, 0));
  SELECT version, action, recorded_at INTO last_version, last_action, last_at
  FROM public.record_versions
  WHERE organization_id = NEW.organization_id AND record_id = NEW.record_id
  ORDER BY version DESC
  LIMIT 1;
  IF last_action IS DISTINCT FROM 'delete' OR last_version <> NEW.deletion_version
     OR last_at >= now() - make_interval(days => public.deleted_record_days()) THEN
    RAISE EXCEPTION 'Only a deletion past the days a deletion can be undone is made final.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'final_deletions_due';
  END IF;
  NEW.marked_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER final_deletions_check BEFORE INSERT ON public.final_deletions
  FOR EACH ROW EXECUTE FUNCTION public.final_deletions_check();
CREATE TRIGGER final_deletions_append_only BEFORE UPDATE OR DELETE ON public.final_deletions
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER final_deletions_no_truncate BEFORE TRUNCATE ON public.final_deletions
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();

-- A restore of a deletion marked final is refused (alongside 0586's checks
-- in record_versions_check, which this leaves as it is).
CREATE FUNCTION public.record_versions_restore_not_final() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.action <> 'restore' THEN
    RETURN NEW;
  END IF;
  -- Takes turns with a mark of the same record (final_deletions_check).
  PERFORM pg_advisory_xact_lock(
    hashtextextended('final_deletion:' || NEW.organization_id::text || ':' || NEW.record_id::text, 0));
  IF EXISTS (
       SELECT 1 FROM public.final_deletions f
       WHERE f.organization_id = NEW.organization_id AND f.record_id = NEW.record_id
         AND f.deletion_version = NEW.version - 1) THEN
    RAISE EXCEPTION 'This record''s deletion is final; it can no longer be restored.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_versions_restore_final';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER record_versions_restore_not_final BEFORE INSERT ON public.record_versions
  FOR EACH ROW EXECUTE FUNCTION public.record_versions_restore_not_final();

-- Every guard trigger fires in replica mode too (D-067).
ALTER TABLE public.final_deletions ENABLE ALWAYS TRIGGER final_deletions_check;
ALTER TABLE public.final_deletions ENABLE ALWAYS TRIGGER final_deletions_append_only;
ALTER TABLE public.final_deletions ENABLE ALWAYS TRIGGER final_deletions_no_truncate;
ALTER TABLE public.record_versions ENABLE ALWAYS TRIGGER record_versions_restore_not_final;
