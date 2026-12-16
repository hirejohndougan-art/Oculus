-- Restoring a deleted record for a set time (S-556a, D-586).
--
-- Numbered 0586 (built as 0584; renumbered when main took 0584 and 0585 for N3 and N11). Then: main's highest was 0581, and 0582 and 0583 given to N7
-- and N12 by train-M3-15.
--
-- Until now a deletion was the record's last version for good (0008): the
-- row went, its history stayed, and nothing could be stored after the
-- deletion version. This migration adds one more action, 'restore', that
-- may follow a deletion version, and only that:
--
-- - a 'restore' version follows the record's latest version, which must be
--   its deletion ('record_versions_restore_after_delete'), and is the row
--   put back as it now stands: the row is INSERTed again first, at the
--   number after the deletion, then the version (as for any write, the row
--   and its version together, 0005's deferred check);
-- - the row comes back as a draft, whatever state it was deleted in
--   ('record_versions_workflow_move'; a published record is never deleted,
--   0012, so it never comes back published);
-- - only within the install's days to restore: the System setting
--   `deletedRecordDays` (1 to 365, 30 when not set); a deletion older than
--   that is final, for every writer ('record_versions_restore_too_late');
-- - the row put back is the record that was deleted
--   ('record_versions_restore_same'): everything as the deletion holds it
--   but `updatedAt`, which never goes backwards, and its fields, each the
--   same or (a list) holding only values it held, so links to records
--   deleted since may be dropped and nothing new is added;
-- - after a restore the record is a living record again: it is saved,
--   deleted (a new deletion version) and restored like any other. Nothing
--   is removed from history, ever (D-067); the deletion and the restore both
--   stay in it and in the audit trail.
--
-- Every other rule of 0008 stays: nothing but a restore follows a deletion,
-- a deleted row is never updated, a deletion version needs its DELETE, and
-- an ID is never used for a new record (a restore puts back the same record,
-- not a new one at version 1).

ALTER TABLE public.record_versions DROP CONSTRAINT record_versions_action_known;
ALTER TABLE public.record_versions ADD CONSTRAINT record_versions_action_known
  CHECK (action IN ('save', 'delete', 'submit_for_review', 'return_to_draft', 'publish',
                    'withdraw', 'restore'));

-- The days a deletion may still be undone (S-556a): the System setting, or
-- 30. A stored value outside 1 to 365 (written by hand) counts as 30.
CREATE FUNCTION public.deleted_record_days() RETURNS integer
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce((
    SELECT (s.settings ->> 'deletedRecordDays')::integer FROM public.system_settings s
    WHERE jsonb_typeof(s.settings -> 'deletedRecordDays') = 'number'
      AND (s.settings ->> 'deletedRecordDays') ~ '^[0-9]{1,3}$'
      AND (s.settings ->> 'deletedRecordDays')::integer BETWEEN 1 AND 365), 30)
$$;

-- The version check of 0123, with the restore added.
CREATE OR REPLACE FUNCTION public.record_versions_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  current_row public.records;
  last_version integer;
  last_action text;
  last_at timestamptz;
  previous jsonb;
  previous_state text;
  previous_identifiers jsonb;
  row_version integer;
  fixed CONSTANT text[] := ARRAY['id', 'organizationId', 'createdAt', 'updatedAt', 'fields'];
BEGIN
  SELECT version, action, recorded_at INTO last_version, last_action, last_at
  FROM public.record_versions
  WHERE organization_id = NEW.organization_id AND record_id = NEW.record_id
  ORDER BY version DESC
  LIMIT 1;
  -- After a deletion only a restore is stored; a restore only after one.
  IF last_action = 'delete' AND NEW.action <> 'restore' THEN
    RAISE EXCEPTION 'Nothing is stored after a record''s deletion version but its restore.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_versions_after_delete';
  END IF;
  IF NEW.action = 'restore' THEN
    IF last_action IS DISTINCT FROM 'delete' THEN
      RAISE EXCEPTION 'A restore follows the record''s deletion version.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'record_versions_restore_after_delete';
    END IF;
    IF last_at < now() - make_interval(days => public.deleted_record_days()) THEN
      RAISE EXCEPTION 'This record was deleted longer ago than the days a deletion can be undone.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'record_versions_restore_too_late';
    END IF;
  END IF;
  row_version := CASE WHEN NEW.action = 'delete' THEN NEW.version - 1 ELSE NEW.version END;
  SELECT * INTO current_row FROM public.records
  WHERE organization_id = NEW.organization_id AND id = NEW.record_id
  FOR NO KEY UPDATE;
  IF NOT FOUND OR current_row.version <> row_version THEN
    RAISE EXCEPTION 'A record version is written with the record write that makes it.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_versions_with_record_write';
  END IF;
  IF coalesce(last_version, 0) <> NEW.version - 1 THEN
    RAISE EXCEPTION 'Record versions are numbered 1, 2, 3 … with no gaps.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_versions_next_number';
  END IF;
  IF NEW.record IS DISTINCT FROM public.record_snapshot(current_row) THEN
    RAISE EXCEPTION 'A record version holds the record exactly as written.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_versions_snapshot_matches';
  END IF;
  IF NEW.version = 1 THEN
    previous := '{}'::jsonb;
    previous_state := NULL;
    previous_identifiers := '{}'::jsonb;
  ELSE
    SELECT record, workflow_state, identifiers INTO previous, previous_state, previous_identifiers
    FROM public.record_versions
    WHERE organization_id = NEW.organization_id AND record_id = NEW.record_id
      AND version = NEW.version - 1;
  END IF;
  -- The state is the row's, never the writer's.
  NEW.workflow_state := current_row.workflow_state;
  IF NEW.version = 1 THEN
    IF NEW.action <> 'save' OR NEW.workflow_state <> 'draft' THEN
      RAISE EXCEPTION 'A new record is saved as a draft.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'record_versions_workflow_move';
    END IF;
  ELSIF NEW.action = 'restore' THEN
    IF NEW.workflow_state <> 'draft' THEN
      RAISE EXCEPTION 'A deleted record comes back as a draft.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'record_versions_workflow_move';
    END IF;
    IF (NEW.record - 'fields' - 'updatedAt') IS DISTINCT FROM (previous - 'fields' - 'updatedAt')
       OR (NEW.record ->> 'updatedAt') < (previous ->> 'updatedAt')
       OR EXISTS (
         SELECT 1 FROM jsonb_each(NEW.record -> 'fields') AS f(key, value)
         WHERE NOT ((previous -> 'fields' -> f.key) = f.value
                    OR (jsonb_typeof(f.value) = 'array'
                        AND jsonb_typeof(previous -> 'fields' -> f.key) = 'array'
                        AND (previous -> 'fields' -> f.key) @> f.value))) THEN
      RAISE EXCEPTION 'A restore puts back the record as it was deleted.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'record_versions_restore_same';
    END IF;
  ELSIF NEW.action IN ('save', 'delete') THEN
    IF NEW.workflow_state IS DISTINCT FROM previous_state THEN
      RAISE EXCEPTION 'Only a workflow action changes a record''s state.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'record_versions_workflow_move';
    END IF;
    IF NEW.action = 'delete' AND NEW.workflow_state = 'published' THEN
      RAISE EXCEPTION 'A published record is withdrawn before it is deleted.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'record_versions_delete_published';
    END IF;
  ELSE
    IF NOT public.workflow_move_allowed(NEW.action, previous_state, NEW.workflow_state) THEN
      RAISE EXCEPTION 'This workflow action can''t make this change of state.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'record_versions_workflow_move';
    END IF;
    IF NEW.record IS DISTINCT FROM previous THEN
      RAISE EXCEPTION 'A workflow action changes the record''s state only.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'record_versions_workflow_move';
    END IF;
  END IF;
  -- The record's identifiers as they stand now, never the writer's (S-061).
  NEW.identifiers := public.record_identifier_snapshot(NEW.organization_id, NEW.record_id);
  NEW.recorded_at := date_trunc('milliseconds', now());
  NEW.written_in := pg_current_xact_id();
  IF NEW.action IN ('submit_for_review', 'return_to_draft', 'publish', 'withdraw') THEN
    NEW.changed_fields := ARRAY['workflowState'];
    RETURN NEW;
  END IF;
  SELECT coalesce(array_agg(name ORDER BY name COLLATE "C"), '{}') INTO NEW.changed_fields
  FROM (
    SELECT k AS name
    FROM (SELECT jsonb_object_keys(NEW.record) AS k
          UNION SELECT jsonb_object_keys(previous)) AS top
    WHERE k <> ALL (fixed) AND (NEW.record -> k) IS DISTINCT FROM (previous -> k)
    UNION ALL
    SELECT 'fields.' || k
    FROM (SELECT jsonb_object_keys(NEW.record -> 'fields') AS k
          UNION SELECT jsonb_object_keys(coalesce(previous -> 'fields', '{}'::jsonb))) AS f
    WHERE (NEW.record -> 'fields' -> k) IS DISTINCT FROM (previous -> 'fields' -> k)
    UNION ALL
    -- A save that changes the record's numbers names each type changed
    -- (S-061). Not after a version written before 0123 (no snapshot to
    -- compare with), and never for a deletion (its changedFields stay empty).
    SELECT 'identifiers.' || k
    FROM (SELECT jsonb_object_keys(NEW.identifiers) AS k
          UNION SELECT jsonb_object_keys(coalesce(previous_identifiers, '{}'::jsonb))) AS i
    WHERE NEW.action = 'save' AND previous_identifiers IS NOT NULL
      AND (NEW.identifiers -> k) IS DISTINCT FROM (previous_identifiers -> k)
  ) AS changed;
  RETURN NEW;
END
$$;

-- A row whose latest version is its deletion can't be written before its
-- DELETE (0008). A row restored since is a living record again.
CREATE OR REPLACE FUNCTION public.records_not_deleted() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (SELECT action FROM public.record_versions
      WHERE organization_id = OLD.organization_id AND record_id = OLD.id
      ORDER BY version DESC LIMIT 1) = 'delete' THEN
    RAISE EXCEPTION 'A record with a deletion version is never written again.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'records_deleted';
  END IF;
  RETURN NEW;
END
$$;

-- 0005's version step, with the restore: a row INSERTed at a number past 1
-- is a deleted record put back, as a draft, at the number after its
-- deletion; anything else past 1 is refused, and an ID with history is
-- never used for a new record.
CREATE OR REPLACE FUNCTION public.records_version_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  last_version integer;
  last_action text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT version, action INTO last_version, last_action
    FROM public.record_versions
    WHERE organization_id = NEW.organization_id AND record_id = NEW.id
    ORDER BY version DESC
    LIMIT 1;
    IF NEW.version <> 1 THEN
      IF last_action IS DISTINCT FROM 'delete' OR NEW.version <> last_version + 1 THEN
        RAISE EXCEPTION 'A new record is version 1.'
          USING ERRCODE = 'integrity_constraint_violation',
                CONSTRAINT = 'records_version_step';
      END IF;
      IF NEW.workflow_state <> 'draft' THEN
        RAISE EXCEPTION 'A deleted record comes back as a draft.'
          USING ERRCODE = 'integrity_constraint_violation',
                CONSTRAINT = 'records_version_step';
      END IF;
      RETURN NEW;
    END IF;
    -- A deleted record's ID is never used again: its history stays its own.
    -- (A record that still exists is refused by the primary key instead.)
    IF last_version IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.records
                       WHERE organization_id = NEW.organization_id AND id = NEW.id) THEN
      RAISE EXCEPTION 'This record ID was used before and can''t be used again.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'records_id_used_before';
    END IF;
  ELSE
    IF NEW.version IS DISTINCT FROM OLD.version + 1 THEN
      RAISE EXCEPTION 'Every write of a record is its next version.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'records_version_step';
    END IF;
    IF NEW.updated_at < OLD.updated_at THEN
      RAISE EXCEPTION 'A record''s updatedAt never goes backwards.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'records_updated_at_backwards';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- The deleted records that can still be restored, newest first, for the
-- Deleted list: each record whose latest version is its deletion, within
-- the days. Read through the service, which filters by what the person may
-- restore. Grants as for the record_versions table's readers (roles.ts).
CREATE INDEX record_versions_deletions ON public.record_versions (organization_id, recorded_at)
  WHERE action = 'delete';

-- Every guard trigger fires in replica mode too (D-067). This migration adds
-- no trigger, but the rule is re-applied so none is ever left ORIGIN.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname, tg.tgname
    FROM pg_catalog.pg_trigger tg
    JOIN pg_catalog.pg_class c ON c.oid = tg.tgrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND NOT tg.tgisinternal
    ORDER BY c.relname, tg.tgname
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ALWAYS TRIGGER %I', t.relname, t.tgname);
  END LOOP;
END
$$;
