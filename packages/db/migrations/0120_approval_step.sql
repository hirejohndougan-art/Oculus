-- The optional approval step, part one (T-035a, D-137): an organization
-- setting, off by default, that system managers turn on or off; while it
-- is on, a record is published only from `ready_for_review` (D-075 left
-- `publish` open from draft and withdrawn because the step was off).
-- Numbered 0120 (0080 on its branch; renumbered at the merge, after main's 0117 and the
-- reservations in docs/SPRINT.md). T-035b adds pending versions.
--
-- 1. The setting, with who changed it last and when, as the time zone has
--    (0029). The writer already may UPDATE organizations.
ALTER TABLE public.organizations
  ADD COLUMN approval_required boolean NOT NULL DEFAULT false,
  ADD COLUMN approval_changed_by uuid REFERENCES public.users (id),
  ADD COLUMN approval_changed_at timestamptz;

-- 2. Every change in the change log: one row per turn on or off, written
--    by the database from the changed row (who: approval_changed_by, which
--    the change must set; when: the database's clock). Append-only.
CREATE TABLE public.approval_step_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  enabled boolean NOT NULL,
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX approval_step_events_time
  ON public.approval_step_events (organization_id, changed_at);

CREATE TRIGGER approval_step_events_append_only
  BEFORE UPDATE OR DELETE ON public.approval_step_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER approval_step_events_no_truncate BEFORE TRUNCATE ON public.approval_step_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.approval_step_events ENABLE ALWAYS TRIGGER approval_step_events_append_only;
ALTER TABLE public.approval_step_events ENABLE ALWAYS TRIGGER approval_step_events_no_truncate;

CREATE FUNCTION public.organizations_log_approval_step() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.approval_required IS DISTINCT FROM OLD.approval_required THEN
    IF NEW.approval_changed_by IS NULL
       OR NEW.approval_changed_by IS NOT DISTINCT FROM OLD.approval_changed_by
          AND NEW.approval_changed_at IS NOT DISTINCT FROM OLD.approval_changed_at THEN
      RAISE EXCEPTION 'A change of the approval step names who made it.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'organizations_approval_changed_by';
    END IF;
    INSERT INTO public.approval_step_events (organization_id, enabled, changed_by)
    VALUES (NEW.id, NEW.approval_required, NEW.approval_changed_by);
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER organizations_log_approval_step
  AFTER UPDATE OF approval_required ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.organizations_log_approval_step();
ALTER TABLE public.organizations ENABLE ALWAYS TRIGGER organizations_log_approval_step;

-- 3. The rule, held by the database too (the service checks it first, under
--    the record's row lock, and says why): while the step is on, a record
--    becomes `published` only from `ready_for_review`.
CREATE FUNCTION public.records_check_approval_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.workflow_state = 'published'
     AND OLD.workflow_state IS DISTINCT FROM 'published'
     AND OLD.workflow_state IS DISTINCT FROM 'ready_for_review'
     AND EXISTS (SELECT 1 FROM public.organizations o
                 WHERE o.id = NEW.organization_id AND o.approval_required) THEN
    RAISE EXCEPTION 'With the approval step on, only a record ready for review is published.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'records_approval_step';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER records_check_approval_step
  BEFORE UPDATE OF workflow_state ON public.records
  FOR EACH ROW EXECUTE FUNCTION public.records_check_approval_step();
ALTER TABLE public.records ENABLE ALWAYS TRIGGER records_check_approval_step;
