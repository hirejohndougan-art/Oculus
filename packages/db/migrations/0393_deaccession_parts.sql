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
-- `records_represents`; UNION ends them on any loop.

CREATE FUNCTION public.deaccessions_parts_withdrawn() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  -- The rows are locked (FOR SHARE) so a publish in flight finishes first
  -- and is seen, and none starts until this commits; the records' trigger
  -- below then sees the completion.
  IF EXISTS (
       WITH RECURSIVE named AS (
         SELECT (x.value #>> '{}')::uuid AS id
         FROM jsonb_array_elements(NEW.definition -> 'recordIds') AS x(value)
       ), below(id) AS (
         SELECT r.id FROM public.records r
         WHERE r.organization_id = NEW.organization_id
           AND (r.parent_id IN (SELECT id FROM named) OR r.represents_id IN (SELECT id FROM named))
         UNION
         SELECT r.id FROM public.records r JOIN below b
           ON r.organization_id = NEW.organization_id
          AND (r.parent_id = b.id OR r.represents_id = b.id)
       )
       SELECT 1 FROM (
         SELECT r.workflow_state FROM public.records r
         WHERE r.organization_id = NEW.organization_id
           AND r.id IN (SELECT id FROM below)
           AND r.id NOT IN (SELECT id FROM named)
         FOR SHARE OF r) AS locked
       WHERE locked.workflow_state IN ('published', 'ready_for_review')) THEN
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

-- Nothing is published under a deaccessioned record: not a part or scan
-- published afterwards, nor a published one moved there.
CREATE FUNCTION public.records_not_under_deaccessioned() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.workflow_state = 'published'
     AND NEW.parent_id IS NOT DISTINCT FROM OLD.parent_id
     AND NEW.represents_id IS NOT DISTINCT FROM OLD.represents_id THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
       WITH RECURSIVE above(id) AS (
         SELECT x.id FROM (VALUES (NEW.parent_id), (NEW.represents_id)) AS x(id)
         WHERE x.id IS NOT NULL
         UNION
         SELECT u.id FROM public.records r JOIN above a
           ON r.organization_id = NEW.organization_id AND r.id = a.id
         CROSS JOIN LATERAL (VALUES (r.parent_id), (r.represents_id)) AS u(id)
         WHERE u.id IS NOT NULL
       )
       SELECT 1 FROM public.deaccession_records d
       WHERE d.organization_id = NEW.organization_id
         AND d.record_id IN (SELECT id FROM above)
         AND d.completed) THEN
    RAISE EXCEPTION 'nothing is published under a deaccessioned record'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'records_under_deaccessioned';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER records_not_under_deaccessioned
  BEFORE INSERT OR UPDATE OF workflow_state, parent_id, represents_id ON public.records
  FOR EACH ROW WHEN (NEW.workflow_state = 'published')
  EXECUTE FUNCTION public.records_not_under_deaccessioned();
ALTER TABLE public.records ENABLE ALWAYS TRIGGER records_not_under_deaccessioned;
