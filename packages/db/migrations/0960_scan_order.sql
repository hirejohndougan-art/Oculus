-- An item's files in their own order (S-878, D-950). Numbered above every
-- number on main (0950) and on the held branches.
--
-- scan_order: where each scan (a digital asset that represents an item)
-- comes among the item's scans, from 0. The public pages list an item's
-- scans in this order, and the first is the item's main picture; scans with
-- no place come after, by title as before (public-scans.ts), as does the
-- staff list (`listScansOf`). Staff set the order with the item's edit
-- permission (the service checks); the Omeka import sets Omeka's order.
-- Who set it and when. A row goes with its scan or its item; a scan moved
-- to another item keeps a row that no longer counts (it names the old item),
-- taken away the next time either item's order is set.

CREATE TABLE public.scan_order (
  organization_id uuid NOT NULL,
  item_id uuid NOT NULL,
  scan_id uuid NOT NULL,
  position integer NOT NULL CONSTRAINT scan_order_position
    CHECK (position >= 0 AND position < 10000),
  set_by uuid NOT NULL REFERENCES public.users (id),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, scan_id),
  CONSTRAINT scan_order_one_place UNIQUE (organization_id, item_id, position),
  CONSTRAINT scan_order_item FOREIGN KEY (organization_id, item_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  CONSTRAINT scan_order_scan FOREIGN KEY (organization_id, scan_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE
);

-- Only a scan of the item is placed among its scans.
CREATE FUNCTION public.scan_order_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.records r
    WHERE r.organization_id = NEW.organization_id AND r.id = NEW.scan_id
      AND r.kind = 'digital_asset' AND r.represents_id = NEW.item_id
  ) THEN
    RAISE EXCEPTION 'Only a scan of the item is placed among its scans.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'scan_order_of_item';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER scan_order_check BEFORE INSERT OR UPDATE ON public.scan_order
  FOR EACH ROW EXECUTE FUNCTION public.scan_order_check();

-- Every guard trigger fires in replica mode too (D-067).
ALTER TABLE public.scan_order ENABLE ALWAYS TRIGGER scan_order_check;
