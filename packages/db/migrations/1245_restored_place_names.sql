-- A restored record keeps the names of its places (S-1652; full review run
-- F16). Amends 0586.
--
-- A place field holds a name, an address and, when known, the place's own
-- record. When that place was deleted after the record was, the restore left
-- the whole value out, so the name somebody typed was lost with the link.
-- It now keeps the name and address and drops only `recordId`
-- (deleted-records.ts). 0586's check let a list lose part of an item but not
-- a single value: it now lets a single value lose its `recordId`, and nothing
-- else. The rest of the function is 0586's, unchanged.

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
                    -- A place that lost only its link (S-1652).
                    OR (jsonb_typeof(f.value) = 'object'
                        AND (previous -> 'fields' -> f.key) - 'recordId' = f.value)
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
