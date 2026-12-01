-- Imported staff-only units are published only after a person confirms they
-- have read them (S-096a, D-188). Numbered 0139 as reserved in
-- docs/SPRINT.md.
--
-- An EAD import keeps which of its units the file marked staff-only
-- (`audience="internal"`, or under such a unit) in
-- ead_imports.staff_only_record_ids (0127, D-142). Their titles,
-- identifiers, names and links sit in the template's usual, public fields
-- (D-141), so publishing one would show what the finding aid's author kept
-- from the public. The rule: such a record becomes `published` only once a
-- person allowed to publish it has confirmed reading it. The service checks
-- first and says why; the database holds the rule for every writer.
--
-- 1. ead_staff_only_reviews: one row per confirmed record, who and when.
--    Append-only: the mark itself (ead_imports) is never changed, and a
--    confirmation is never taken back. IDs only, no foreign key on the
--    record, as the mark has: a deleted unit's row stays.
CREATE TABLE public.ead_staff_only_reviews (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  record_id uuid NOT NULL,
  -- A person, never a job.
  confirmed_by text NOT NULL CONSTRAINT ead_staff_only_reviews_confirmed_by_format
    CHECK (confirmed_by ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  -- The database's clock, never the caller's.
  confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id)
);

-- "Is this record marked?" is asked at every publish.
CREATE INDEX ead_imports_staff_only ON public.ead_imports USING gin (staff_only_record_ids);

-- 2. Whether an import marked the record staff-only, and whether that mark
--    still waits for its confirmation.
CREATE FUNCTION public.record_marked_staff_only(organization uuid, record uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.ead_imports i
                 WHERE i.organization_id = organization
                   AND i.staff_only_record_ids @> ARRAY[record])
$$;

CREATE FUNCTION public.record_staff_only_unconfirmed(organization uuid, record uuid)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT public.record_marked_staff_only(organization, record)
     AND NOT EXISTS (SELECT 1 FROM public.ead_staff_only_reviews v
                     WHERE v.organization_id = organization AND v.record_id = record)
$$;

-- 3. A confirmation is stamped by the database, is only for a record an
--    import marked, and is never changed or removed.
CREATE FUNCTION public.ead_staff_only_reviews_fixed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT public.record_marked_staff_only(NEW.organization_id, NEW.record_id) THEN
      RAISE EXCEPTION 'Only a record an import marked staff-only is confirmed.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'ead_staff_only_reviews_marked';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.users u
                   WHERE u.id = substring(NEW.confirmed_by from 6)::uuid) THEN
      RAISE EXCEPTION 'A confirmation is made by a person with an account.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'ead_staff_only_reviews_person';
    END IF;
    NEW.confirmed_at := clock_timestamp();
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A confirmation is never changed or removed.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'ead_staff_only_reviews_fixed';
END
$$;

CREATE TRIGGER ead_staff_only_reviews_fixed
  BEFORE INSERT OR UPDATE OR DELETE ON public.ead_staff_only_reviews
  FOR EACH ROW EXECUTE FUNCTION public.ead_staff_only_reviews_fixed();
CREATE TRIGGER ead_staff_only_reviews_no_truncate
  BEFORE TRUNCATE ON public.ead_staff_only_reviews
  FOR EACH STATEMENT EXECUTE FUNCTION public.ead_staff_only_reviews_fixed();
ALTER TABLE public.ead_staff_only_reviews ENABLE ALWAYS TRIGGER ead_staff_only_reviews_fixed;
ALTER TABLE public.ead_staff_only_reviews ENABLE ALWAYS TRIGGER ead_staff_only_reviews_no_truncate;

-- 4. A unit's public values are inherited by the units under it, and a
--    child's public output carries them whether or not the unit above is
--    published (core's public-output rules). So an unconfirmed staff-only
--    unit also holds back everything under it: true when any unit above
--    `record` (not the record itself) is marked and unconfirmed. Walks up
--    at most 64 levels, the arrangement's own limit (0006).
CREATE FUNCTION public.record_under_unconfirmed_staff_only(organization uuid, parent uuid)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  WITH RECURSIVE up(id, depth) AS (
    SELECT parent, 1
    UNION ALL
    SELECT r.parent_id, up.depth + 1
    FROM up JOIN public.records r ON r.organization_id = organization AND r.id = up.id
    WHERE up.id IS NOT NULL AND up.depth <= 64
  )
  SELECT EXISTS (SELECT 1 FROM up
                 WHERE up.id IS NOT NULL
                   AND public.record_staff_only_unconfirmed(organization, up.id))
$$;

-- 5. The rule, for every writer and every path (a person's publish, the
--    approval step, the access-holds pass, direct SQL): a record becomes
--    `published` only if neither it nor any unit above it is a marked unit
--    still waiting for its confirmation.
CREATE FUNCTION public.records_check_staff_only_review() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.workflow_state = 'published'
     AND OLD.workflow_state IS DISTINCT FROM 'published' THEN
    IF public.record_staff_only_unconfirmed(NEW.organization_id, NEW.id) THEN
      RAISE EXCEPTION 'An imported staff-only unit is published only after someone confirms reading it.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'records_staff_only_review';
    END IF;
    IF public.record_under_unconfirmed_staff_only(NEW.organization_id, NEW.parent_id) THEN
      RAISE EXCEPTION 'A unit under an imported staff-only unit is published only after that unit is confirmed.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'records_staff_only_above';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER records_check_staff_only_review
  BEFORE UPDATE OF workflow_state ON public.records
  FOR EACH ROW EXECUTE FUNCTION public.records_check_staff_only_review();
ALTER TABLE public.records ENABLE ALWAYS TRIGGER records_check_staff_only_review;

-- 6. And nothing published is moved under one: a unit that is published,
--    or has a published unit anywhere under it, can't be filed under a
--    marked unit still waiting for its confirmation (it would inherit that
--    unit's values in public at once).
CREATE FUNCTION public.records_check_staff_only_move() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL
     AND NEW.parent_id IS DISTINCT FROM OLD.parent_id
     AND public.record_under_unconfirmed_staff_only(NEW.organization_id, NEW.parent_id)
     AND (NEW.workflow_state = 'published' OR EXISTS (
       WITH RECURSIVE down(id, state, depth) AS (
         SELECT r.id, r.workflow_state, 1 FROM public.records r
         WHERE r.organization_id = NEW.organization_id AND r.parent_id = NEW.id
         UNION ALL
         SELECT r.id, r.workflow_state, down.depth + 1
         FROM down JOIN public.records r
           ON r.organization_id = NEW.organization_id AND r.parent_id = down.id
         WHERE down.depth <= 64
       )
       SELECT 1 FROM down WHERE state = 'published')) THEN
    RAISE EXCEPTION 'A published unit can''t be moved under an imported staff-only unit nobody has confirmed.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'records_staff_only_above';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER records_check_staff_only_move
  BEFORE UPDATE OF parent_id ON public.records
  FOR EACH ROW EXECUTE FUNCTION public.records_check_staff_only_move();
ALTER TABLE public.records ENABLE ALWAYS TRIGGER records_check_staff_only_move;
