-- The proposer may record the board's decision (S-311, D-464; John's answer,
-- claude.ai chat, 2026-12-07 23:40 CT). 0370's deaccessions_guard, unchanged
-- but for one rule: approving a proposed deaccession, the approval is still
-- recorded by the user saving it, and a second person's approval is never
-- the proposer's; a board decision may now be recorded by the proposer, but
-- only with the meeting's day (decidedOn) and minute or resolution
-- reference, both non-empty. The stored version then names the same user as
-- proposer (proposedBy) and as recorder (approval.by, saved_by), which is
-- the change log naming them as both. The trigger is 0370's and keeps
-- firing in replica mode too (ENABLE ALWAYS).

CREATE OR REPLACE FUNCTION public.deaccessions_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  before_status text;
  after_status text := NEW.definition ->> 'status';
  approval jsonb := NEW.definition -> 'approval';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new deaccession starts at version 1' USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_version_step';
    END IF;
    IF after_status IS DISTINCT FROM 'proposed'
       OR (NEW.definition ->> 'proposedBy') IS DISTINCT FROM NEW.created_by::text
       OR approval IS NOT NULL THEN
      RAISE EXCEPTION 'a new deaccession is proposed by the one who makes it'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_proposed';
    END IF;
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
    NEW.updated_by := NEW.created_by;
    RETURN NEW;
  END IF;
  before_status := OLD.definition ->> 'status';
  IF NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id
     OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at
     OR NEW.definition ->> 'proposedBy' IS DISTINCT FROM OLD.definition ->> 'proposedBy'
     OR NEW.definition ->> 'proposedOn' IS DISTINCT FROM OLD.definition ->> 'proposedOn' THEN
    RAISE EXCEPTION 'a deaccession''s identity and proposal never change' USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_identity_fixed';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'a deaccession''s version goes up by one on every change'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_version_step';
  END IF;
  IF NOT ((before_status = 'proposed'
           AND after_status IN ('proposed', 'approved', 'rejected', 'cancelled'))
          OR (before_status = 'approved' AND after_status IN ('approved', 'completed', 'cancelled'))) THEN
    RAISE EXCEPTION 'a % deaccession can''t become %', before_status, after_status
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_steps';
  END IF;
  -- What was proposed is what is decided: fixed from the first step on
  -- (the approving save can't swap the records), and whatever was approved
  -- stays as approved.
  IF (before_status <> 'proposed' OR after_status <> 'proposed') AND (
       NEW.definition -> 'recordIds' IS DISTINCT FROM OLD.definition -> 'recordIds'
       OR NEW.definition -> 'reason' IS DISTINCT FROM OLD.definition -> 'reason'
       OR NEW.definition -> 'reasonNote' IS DISTINCT FROM OLD.definition -> 'reasonNote'
       OR (before_status <> 'proposed'
           AND NEW.definition -> 'approval' IS DISTINCT FROM OLD.definition -> 'approval')
       OR (before_status <> 'proposed'
           AND NEW.definition ->> 'donorNotice' IS DISTINCT FROM OLD.definition ->> 'donorNotice'
           AND NOT (OLD.definition ->> 'donorNotice' = 'to_notify'
                    AND NEW.definition ->> 'donorNotice' = 'notified'))
       OR (before_status <> 'proposed'
           AND NEW.definition -> 'restrictionsReviewed'
               IS DISTINCT FROM OLD.definition -> 'restrictionsReviewed')) THEN
    RAISE EXCEPTION 'what was proposed and approved is fixed'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_approved_fixed';
  END IF;
  -- While proposed, only the proposer changes what is proposed, so the one
  -- who approves never chose it.
  IF before_status = 'proposed' AND NEW.updated_by <> OLD.created_by AND (
       NEW.definition -> 'recordIds' IS DISTINCT FROM OLD.definition -> 'recordIds'
       OR NEW.definition -> 'reason' IS DISTINCT FROM OLD.definition -> 'reason'
       OR NEW.definition -> 'reasonNote' IS DISTINCT FROM OLD.definition -> 'reasonNote') THEN
    RAISE EXCEPTION 'only the one who proposed it changes what is proposed'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_proposer_only';
  END IF;
  IF after_status = 'approved' AND before_status = 'proposed' THEN
    -- The approval is recorded by the user saving it: a second person's
    -- approval, never the proposer's; a board decision recorded by anyone
    -- else, or by the proposer with the meeting's day and minute reference
    -- (S-311, D-464; D-339). NULL-safe throughout (updated_by and
    -- created_by are NOT NULL): a missing kind or author is refused.
    IF approval IS NULL OR jsonb_typeof(approval) IS DISTINCT FROM 'object'
       OR (approval ->> 'by') IS DISTINCT FROM NEW.updated_by::text
       OR coalesce(approval ->> 'kind', '') NOT IN ('person', 'board')
       OR (NEW.updated_by = OLD.created_by
           AND NOT (approval ->> 'kind' = 'board'
                    AND coalesce(btrim(approval ->> 'decidedOn'), '') <> ''
                    AND coalesce(btrim(approval ->> 'minute'), '') <> '')) THEN
      RAISE EXCEPTION 'an approval is a second person''s, or a board decision with its day and minute'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_second_person';
    END IF;
  ELSIF before_status = 'proposed' AND approval IS NOT NULL AND after_status <> 'approved' THEN
    RAISE EXCEPTION 'only an approved deaccession has an approval'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_second_person';
  END IF;
  IF after_status = 'completed' AND before_status = 'approved' THEN
    -- What completing needs, for every writer: the disposal, the day it
    -- left and the day it was completed, and the donor told (or not
    -- needing it).
    IF jsonb_typeof(NEW.definition -> 'disposal') IS DISTINCT FROM 'object'
       OR coalesce(NEW.definition #>> '{disposal,method}', '') = ''
       OR coalesce(NEW.definition #>> '{disposal,disposedOn}', '') = ''
       OR coalesce(NEW.definition ->> 'completedOn', '') = ''
       OR coalesce(NEW.definition ->> 'donorNotice', '') NOT IN ('not_needed', 'notified') THEN
      RAISE EXCEPTION 'record the disposal and tell the donor before completing'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_complete';
    END IF;
    -- The records are locked (FOR SHARE) so a publish in flight finishes
    -- first and is seen, and none starts until this commits; the publish
    -- trigger below then sees the completion.
    IF EXISTS (
         SELECT 1 FROM (
           SELECT r.workflow_state FROM public.records r
           WHERE r.organization_id = NEW.organization_id
             AND r.id IN (SELECT (x.value #>> '{}')::uuid
                          FROM jsonb_array_elements(NEW.definition -> 'recordIds') AS x(value))
           FOR SHARE OF r) AS locked
         WHERE locked.workflow_state = 'published') THEN
      RAISE EXCEPTION 'withdraw its published records before completing a deaccession'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_withdraw_first';
    END IF;
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;
