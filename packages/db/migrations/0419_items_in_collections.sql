-- An item (an `object` record) can be filed in one collection (S-373a,
-- D-373). The collection is the item's `parent_id`, as an archival unit's
-- parent is, so every walk that follows `parent_id` (the arrangement guard's
-- loop and depth limits, the holds and restrictions of accessions, the
-- deaccession parts, the staff-only import review, the OAI-PMH sets and the
-- public contents of a finding aid) reaches filed items without a second
-- model to keep in step.
--
-- 0002 let only archival units have a parent; now objects may too. The
-- writer (record-checks.ts) checks that the parent is an archival unit not
-- at level `item`; this trigger backs it for every writer (D-060: checks
-- back up core, never go beyond it), and refuses a unit becoming an `item`
-- while items are filed in it.

DO $$
DECLARE
  found text;
BEGIN
  SELECT c.conname INTO found
  FROM pg_catalog.pg_constraint c
  WHERE c.conrelid = 'public.records'::regclass AND c.contype = 'c'
    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%archival_unit%'
    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%parent_id IS NULL%';
  IF found IS NULL THEN
    RAISE EXCEPTION 'The records table''s parent check (0002) was not found.';
  END IF;
  EXECUTE format('ALTER TABLE public.records DROP CONSTRAINT %I', found);
END
$$;

ALTER TABLE public.records ADD CONSTRAINT records_parent_kinds
  CHECK (kind IN ('archival_unit', 'object') OR parent_id IS NULL);

CREATE FUNCTION public.records_item_collection_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  parent_kind text;
  parent_level text;
BEGIN
  -- The organization's arrangement lock first (0006, D-065), so filing an
  -- item and a level change of its unit can't pass each other's checks; a
  -- second statement under Read Committed then sees what committed.
  IF NEW.kind = 'object' AND NEW.parent_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
          OR NEW.kind IS DISTINCT FROM OLD.kind) THEN
    PERFORM public.arrangement_lock(NEW.organization_id);
    SELECT kind, level INTO parent_kind, parent_level FROM public.records
    WHERE organization_id = NEW.organization_id AND id = NEW.parent_id
    FOR SHARE;
    IF parent_kind IS DISTINCT FROM 'archival_unit' OR parent_level = 'item' THEN
      RAISE EXCEPTION 'An item can be filed only in an archival unit that isn''t an item.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'records_item_collection';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE'
     AND (NEW.kind IS DISTINCT FROM 'archival_unit' OR NEW.level = 'item')
     AND (OLD.kind IS DISTINCT FROM NEW.kind OR OLD.level IS DISTINCT FROM NEW.level) THEN
    PERFORM public.arrangement_lock(NEW.organization_id);
    IF EXISTS (SELECT 1 FROM public.records r
               WHERE r.organization_id = NEW.organization_id AND r.parent_id = NEW.id
                 AND r.kind = 'object') THEN
      RAISE EXCEPTION 'Items are filed in this unit, so it can''t become an item.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'records_item_collection';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER records_item_collection_guard
  BEFORE INSERT OR UPDATE OF parent_id, level, kind ON public.records
  FOR EACH ROW EXECUTE FUNCTION public.records_item_collection_guard();
ALTER TABLE public.records ENABLE ALWAYS TRIGGER records_item_collection_guard;
