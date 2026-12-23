-- A treatment's proposer doesn't approve it (S-634, D-694), as a
-- deaccession's never could (0475), except the finished treatment a care
-- task writes (S-555), which one person who may publish signs off alone
-- (John, 2026-12-23: "One"). The guard of 0476_conservation_treatments.sql,
-- with that rule added and a care task's ID kept fixed; everything else in
-- it is unchanged. (Built as 0703; renumbered above main's highest.)

CREATE OR REPLACE FUNCTION public.conservation_treatments_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  before public.conservation_treatments;
  before_status text;
  after_status text := NEW.definition ->> 'status';
  approval jsonb := NEW.definition -> 'approval';
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'a treatment''s saved versions are never changed or deleted'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_insert_only';
  END IF;
  -- Two saves from the same version both pass here; the primary key keeps
  -- the second out (the service answers it as a conflict).
  SELECT t.* INTO before FROM public.conservation_treatments t
  WHERE t.organization_id = NEW.organization_id AND t.id = NEW.id
  ORDER BY t.version DESC LIMIT 1;
  NEW.saved_at := clock_timestamp();
  IF before.id IS NULL THEN
    IF NEW.version <> 1 OR after_status IS DISTINCT FROM 'proposed'
       OR (NEW.definition ->> 'proposedBy') IS DISTINCT FROM NEW.saved_by::text
       OR approval IS NOT NULL THEN
      RAISE EXCEPTION 'a new treatment is version 1, proposed by the one who saves it'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'conservation_treatments_proposed';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.version <> before.version + 1 THEN
    RAISE EXCEPTION 'a treatment''s version goes up by one on every save'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_version_step';
  END IF;
  before_status := before.definition ->> 'status';
  -- From the definition: a generated column isn't computed yet in a BEFORE trigger.
  IF NEW.definition ->> 'recordId' IS DISTINCT FROM before.definition ->> 'recordId'
     OR NEW.definition ->> 'proposedBy' IS DISTINCT FROM before.definition ->> 'proposedBy'
     OR NEW.definition ->> 'proposedOn' IS DISTINCT FROM before.definition ->> 'proposedOn'
     OR NEW.definition ->> 'careTaskId' IS DISTINCT FROM before.definition ->> 'careTaskId' THEN
    RAISE EXCEPTION 'what was treated, who proposed it and when never change'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_identity_fixed';
  END IF;
  IF NOT ((before_status = 'proposed' AND after_status IN ('proposed', 'approved', 'cancelled'))
          OR (before_status = 'approved'
              AND after_status IN ('approved', 'completed', 'cancelled'))) THEN
    RAISE EXCEPTION 'a % treatment can''t become %', before_status, after_status
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_steps';
  END IF;
  IF before.definition -> 'approval' IS NOT NULL
     AND approval IS DISTINCT FROM before.definition -> 'approval' THEN
    RAISE EXCEPTION 'an approval, once given, stays as given'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_approval_fixed';
  END IF;
  IF before.definition -> 'approval' IS NULL AND approval IS NOT NULL
     AND (jsonb_typeof(approval) IS DISTINCT FROM 'object'
          OR (approval ->> 'by') IS DISTINCT FROM NEW.saved_by::text) THEN
    RAISE EXCEPTION 'an approval is recorded by the one who saves it'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_approval_by';
  END IF;
  -- Two people (S-634, D-694): the one who proposed it doesn't approve it,
  -- unless it is the record's own care task's finished work (S-555): one
  -- person who may publish signs that off alone. Approvals given before
  -- this migration stay as they are.
  IF before.definition -> 'approval' IS NULL AND approval IS NOT NULL
     AND (approval ->> 'by') IS NOT DISTINCT FROM (before.definition ->> 'proposedBy')
     AND NOT (
       (before.definition ->> 'careTaskId') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       AND EXISTS (
         SELECT 1 FROM public.care_tasks c
         WHERE c.organization_id = NEW.organization_id
           AND c.id = (before.definition ->> 'careTaskId')::uuid
           AND c.record_id::text = NEW.definition ->> 'recordId'
       )
     ) THEN
    RAISE EXCEPTION 'a treatment is approved by someone other than its proposer'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'conservation_treatments_approval_other';
  END IF;
  RETURN NEW;
END
$$;
