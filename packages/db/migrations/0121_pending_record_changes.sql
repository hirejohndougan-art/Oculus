-- The optional approval step, part two (T-035b1, D-140): while the step is
-- on (0120), an edit of a published record is proposed instead of saved,
-- and a reviewer approves or rejects it. Numbered 0121 (0082 on its branch;
-- renumbered at the merge, see docs/SPRINT.md); built on T-035a's 0120.
--
-- One row per proposed change: the update request as it was asked
-- (`request`: the draft and the update's options, never the expected
-- version, which is `base_version`), who proposed it and when, and how it
-- ended. Approving runs the same update the service runs for a save, at
-- `base_version`, in the approver's transaction, so every check holds at
-- the moment the change becomes public; `applied_version` is the version it
-- made. At most one change of a record waits at a time.
--
-- No foreign key to the record: the log outlives a record deleted later
-- (as record versions' history does in the change log).
CREATE TABLE public.pending_record_changes (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT pending_record_changes_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  record_id uuid NOT NULL,
  base_version integer NOT NULL CHECK (base_version >= 1),
  request jsonb NOT NULL CHECK (jsonb_typeof(request) = 'object' AND octet_length(request::text) <= 4194304),
  reason text CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 2000),
  proposed_by uuid NOT NULL REFERENCES public.users (id),
  proposed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by uuid REFERENCES public.users (id),
  decided_at timestamptz,
  decision_reason text CHECK (decision_reason IS NULL OR char_length(decision_reason) BETWEEN 1 AND 2000),
  -- The version the approval made, or the base version itself when the
  -- change was of the record's numbers only (identifiers make no version).
  applied_version integer CHECK (applied_version IS NULL OR applied_version >= base_version),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT pending_record_changes_decided CHECK (
    CASE state
      WHEN 'pending' THEN decided_by IS NULL AND decided_at IS NULL AND applied_version IS NULL
        AND decision_reason IS NULL
      WHEN 'approved' THEN decided_by IS NOT NULL AND decided_at IS NOT NULL
        AND applied_version IS NOT NULL
      ELSE decided_by IS NOT NULL AND decided_at IS NOT NULL AND applied_version IS NULL
    END)
);

-- At most one change of a record waits.
CREATE UNIQUE INDEX pending_record_changes_one_waiting
  ON public.pending_record_changes (organization_id, record_id) WHERE state = 'pending';
CREATE INDEX pending_record_changes_queue
  ON public.pending_record_changes (organization_id, state, proposed_at);

-- A change is decided once, and nothing but its decision ever changes; the
-- database stamps when. Never deleted.
CREATE FUNCTION public.pending_record_changes_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'pending' THEN
      RAISE EXCEPTION 'A proposed change starts pending.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'pending_record_changes_guard';
    END IF;
    NEW.proposed_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF OLD.state <> 'pending'
     OR NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id
     OR NEW.record_id <> OLD.record_id OR NEW.base_version <> OLD.base_version
     OR NEW.request <> OLD.request OR NEW.reason IS DISTINCT FROM OLD.reason
     OR NEW.proposed_by <> OLD.proposed_by OR NEW.proposed_at <> OLD.proposed_at THEN
    RAISE EXCEPTION 'A proposed change is decided once, and nothing else of it changes.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'pending_record_changes_guard';
  END IF;
  NEW.decided_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER pending_record_changes_guard BEFORE INSERT OR UPDATE ON public.pending_record_changes
  FOR EACH ROW EXECUTE FUNCTION public.pending_record_changes_guard();
CREATE TRIGGER pending_record_changes_no_delete BEFORE DELETE ON public.pending_record_changes
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER pending_record_changes_no_truncate BEFORE TRUNCATE ON public.pending_record_changes
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.pending_record_changes ENABLE ALWAYS TRIGGER pending_record_changes_guard;
ALTER TABLE public.pending_record_changes ENABLE ALWAYS TRIGGER pending_record_changes_no_delete;
ALTER TABLE public.pending_record_changes ENABLE ALWAYS TRIGGER pending_record_changes_no_truncate;
