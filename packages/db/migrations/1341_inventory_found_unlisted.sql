-- A record found in an inventory that wasn't on its list (F48, S-1970).
--
-- Marking one adds it. Taking that mark back left it on the list as "still to
-- find", so finishing flagged it missing though nobody had looked for it: one
-- wrong scan was enough. `added` says which entries came that way, and the
-- writer may take one of those off again while its inventory is open. What
-- the inventory listed when it started is never taken off, and a finished
-- inventory keeps every entry, as before. Entries made before this stay as
-- they are, as listed ones.

ALTER TABLE public.inventory_entries ADD COLUMN added boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.inventory_entries_taken_off() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  parent_state text;
BEGIN
  SELECT i.state INTO parent_state FROM public.inventories i
  WHERE i.organization_id = OLD.organization_id AND i.id = OLD.inventory_id
  FOR SHARE;
  IF parent_state IS DISTINCT FROM 'open' OR NOT OLD.added THEN
    RAISE EXCEPTION 'Only a record found though it wasn''t listed is taken off, while its inventory is open.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'inventory_entries_kept';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER inventory_entries_taken_off BEFORE DELETE ON public.inventory_entries
  FOR EACH ROW EXECUTE FUNCTION public.inventory_entries_taken_off();
ALTER TABLE public.inventory_entries ENABLE ALWAYS TRIGGER inventory_entries_taken_off;
