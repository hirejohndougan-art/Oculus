-- S-312 (D-339 amended): a deaccessioned record's parts and scans.
--
-- The parts filed under a record (`parent_id`, all the way down) and its
-- scans (`represents_id`, and theirs) don't leave with it unless the
-- deaccession names them. Completing a deaccession is refused while one of
-- them that it doesn't name is published or waiting for review (withdraw
-- it, keep it a draft, name it in the deaccession before approval, or move
-- it elsewhere first); and no record is published, or moved while
-- published, under a record whose deaccession was completed (its public
-- page would hang from the missing page of a record that left the
-- collection, D-133).
--
-- The service checks the same before approval and again at completion and
-- lists the parts and scans for the people deciding; these triggers hold
-- the line for every writer. Both walks follow `parent_id` and
-- `represents_id` through the indexes `records_parent` and
-- `records_represents`, at most 70 steps (the arrangement's 64 levels and
-- scans below them; UNION ALL with a depth, as 0139's walks).
--
-- Completing and a write that could put something public under a
-- deaccessioned record take the organization's advisory lock of class 393
-- (completing alone, the others together), so neither runs its check
-- before the other has committed: a part inserted or moved into the tree
-- while a deaccession completes is seen by one of them. Records' writes
-- that change the arrangement run in Read Committed, so each check reads
-- after the lock.

CREATE FUNCTION public.deaccessions_parts_withdrawn() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(393, hashtext(NEW.organization_id::text));
  IF EXISTS (
       WITH RECURSIVE named AS (
         SELECT (x.value #>> '{}')::uuid AS id
         FROM jsonb_array_elements(NEW.definition -> 'recordIds') AS x(value)
       ), below(id, state, depth) AS (
         SELECT r.id, r.workflow_state, 1 FROM public.records r
         WHERE r.organization_id = NEW.organization_id
           AND (r.parent_id IN (SELECT id FROM named) OR r.represents_id IN (SELECT id FROM named))
         UNION ALL
         SELECT r.id, r.workflow_state, b.depth + 1 FROM below b JOIN public.records r
           ON r.organization_id = NEW.organization_id
          AND (r.parent_id = b.id OR r.represents_id = b.id)
         WHERE b.depth < 70
       )
       SELECT 1 FROM below
       WHERE state IN ('published', 'ready_for_review')
         AND id NOT IN (SELECT id FROM named)) THEN
    RAISE EXCEPTION 'withdraw or move the published parts and scans of its records before completing a deaccession'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_parts_withdrawn';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER deaccessions_parts_withdrawn BEFORE UPDATE ON public.deaccessions
  FOR EACH ROW
  WHEN (NEW.definition ->> 'status' = 'completed'
        AND OLD.definition ->> 'status' IS DISTINCT FROM 'completed')
  EXECUTE FUNCTION public.deaccessions_parts_withdrawn();
ALTER TABLE public.deaccessions ENABLE ALWAYS TRIGGER deaccessions_parts_withdrawn;

-- Nothing public under a deaccessioned record: not a record published (or
-- made published) there, nor a record moved there that is published or
-- has anything published or waiting for review under it.
CREATE FUNCTION public.records_not_under_deaccessioned() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  moved boolean := TG_OP = 'INSERT'
    OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
    OR NEW.represents_id IS DISTINCT FROM OLD.represents_id;
BEGIN
  IF NEW.parent_id IS NULL AND NEW.represents_id IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock_shared(393, hashtext(NEW.organization_id::text));
  IF NOT EXISTS (
       WITH RECURSIVE above(id, depth) AS (
         SELECT x.id, 1 FROM (VALUES (NEW.parent_id), (NEW.represents_id)) AS x(id)
         WHERE x.id IS NOT NULL
         UNION ALL
         SELECT u.id, a.depth + 1 FROM above a JOIN public.records r
           ON r.organization_id = NEW.organization_id AND r.id = a.id
         CROSS JOIN LATERAL (VALUES (r.parent_id), (r.represents_id)) AS u(id)
         WHERE u.id IS NOT NULL AND a.depth < 70
       )
       SELECT 1 FROM public.deaccession_records d
       WHERE d.organization_id = NEW.organization_id
         AND d.record_id IN (SELECT id FROM above)
         AND d.completed) THEN
    RETURN NEW;
  END IF;
  IF NEW.workflow_state = 'published'
     OR (moved AND EXISTS (
       WITH RECURSIVE below(id, state, depth) AS (
         SELECT r.id, r.workflow_state, 1 FROM public.records r
         WHERE r.organization_id = NEW.organization_id
           AND (r.parent_id = NEW.id OR r.represents_id = NEW.id)
         UNION ALL
         SELECT r.id, r.workflow_state, b.depth + 1 FROM below b JOIN public.records r
           ON r.organization_id = NEW.organization_id
          AND (r.parent_id = b.id OR r.represents_id = b.id)
         WHERE b.depth < 70
       )
       SELECT 1 FROM below WHERE state IN ('published', 'ready_for_review'))) THEN
    RAISE EXCEPTION 'nothing is published under a deaccessioned record'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'records_under_deaccessioned';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER records_not_under_deaccessioned_new BEFORE INSERT ON public.records
  FOR EACH ROW WHEN (NEW.parent_id IS NOT NULL OR NEW.represents_id IS NOT NULL)
  EXECUTE FUNCTION public.records_not_under_deaccessioned();
ALTER TABLE public.records ENABLE ALWAYS TRIGGER records_not_under_deaccessioned_new;

CREATE TRIGGER records_not_under_deaccessioned
  BEFORE UPDATE OF workflow_state, parent_id, represents_id ON public.records
  FOR EACH ROW
  WHEN ((NEW.workflow_state = 'published' AND OLD.workflow_state <> 'published')
        OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
        OR NEW.represents_id IS DISTINCT FROM OLD.represents_id)
  EXECUTE FUNCTION public.records_not_under_deaccessioned();
ALTER TABLE public.records ENABLE ALWAYS TRIGGER records_not_under_deaccessioned;
