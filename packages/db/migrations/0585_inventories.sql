-- Inventory checks (T-148a, D-501's T-148 section). Built as 0498 (N11's first), renumbered 0585 by train-M3-16.
--
-- An inventory checks what is really on the shelves: it is started for a
-- site, a place (room, shelf or box, with everything inside it) or a saved
-- set, lists the records that should be there with the place each is
-- recorded in, and each is marked found in place, found elsewhere (and
-- where) or missing. Finishing turns what was never found into "missing",
-- optionally writes down where the "elsewhere" ones were found (ordinary
-- storage moves, made by the service in the same transaction), and keeps the
-- inventory for good with its day and who did it. A record is flagged
-- missing from its latest finished inventory until a later storage move
-- (read from storage_moves) or a later inventory finds it: nothing is
-- stored for the flag, so it can't go out of step.
--
-- `scope` is `{ "kind": "site" }`, `{ "kind": "location", "locationId": … }`
-- or `{ "kind": "set", "setId": … }`. No foreign key to the records or to
-- places: the records and places an inventory names stay as they were
-- written, even when one is deleted later (storage's own rules keep a place
-- that was ever moved to).
--
-- STAFF ONLY: nothing public reads these tables. The writer may INSERT and
-- UPDATE (roles.ts), never DELETE. A finished inventory can't change; an
-- entry changes only while its inventory is open (both triggers are ENABLE
-- ALWAYS, D-067).

CREATE TABLE public.inventories (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT inventories_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  site_id uuid NOT NULL,
  name text NOT NULL CONSTRAINT inventories_name_shape
    CHECK (char_length(name) BETWEEN 1 AND 200 AND name !~ '[\x01-\x1f\x7f]'),
  scope jsonb NOT NULL CONSTRAINT inventories_scope_shape
    CHECK (jsonb_typeof(scope) = 'object'
           AND scope ->> 'kind' IN ('site', 'location', 'set')
           AND octet_length(scope::text) <= 512),
  state text NOT NULL DEFAULT 'open' CONSTRAINT inventories_state CHECK (state IN ('open', 'finished')),
  started_by uuid NOT NULL REFERENCES public.users (id),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_by uuid REFERENCES public.users (id),
  finished_at timestamptz,
  moves_applied boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CONSTRAINT inventories_version_range CHECK (version >= 1),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  CONSTRAINT inventories_finish_shape
    CHECK ((state = 'open' AND finished_by IS NULL AND finished_at IS NULL AND NOT moves_applied)
           OR (state = 'finished' AND finished_by IS NOT NULL AND finished_at IS NOT NULL))
);

CREATE INDEX inventories_site ON public.inventories (organization_id, site_id, started_at DESC);
CREATE INDEX inventories_finished ON public.inventories (organization_id, finished_at)
  WHERE state = 'finished';

CREATE TABLE public.inventory_entries (
  organization_id uuid NOT NULL,
  inventory_id uuid NOT NULL,
  record_id uuid NOT NULL,
  expected_location_id uuid,
  outcome text NOT NULL DEFAULT 'pending'
    CONSTRAINT inventory_entries_outcome CHECK (outcome IN ('pending', 'in_place', 'elsewhere', 'missing')),
  found_location_id uuid,
  note text CONSTRAINT inventory_entries_note
    CHECK (note IS NULL OR (char_length(note) BETWEEN 1 AND 2000 AND note !~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]')),
  checked_by uuid REFERENCES public.users (id),
  checked_at timestamptz,
  applied_at timestamptz,
  PRIMARY KEY (organization_id, inventory_id, record_id),
  FOREIGN KEY (organization_id, inventory_id)
    REFERENCES public.inventories (organization_id, id),
  CONSTRAINT inventory_entries_found_shape
    CHECK ((outcome = 'elsewhere') = (found_location_id IS NOT NULL)),
  CONSTRAINT inventory_entries_checked_shape
    CHECK ((outcome = 'pending') = (checked_at IS NULL AND checked_by IS NULL)),
  CONSTRAINT inventory_entries_applied_shape
    CHECK (applied_at IS NULL OR outcome = 'elsewhere')
);

CREATE INDEX inventory_entries_record ON public.inventory_entries (organization_id, record_id);

CREATE FUNCTION public.inventories_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.state = 'finished' THEN
    RAISE EXCEPTION 'A finished inventory is kept as it was.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'inventories_finished_kept';
  END IF;
  IF (NEW.organization_id, NEW.id, NEW.site_id, NEW.scope, NEW.started_by, NEW.started_at)
     IS DISTINCT FROM (OLD.organization_id, OLD.id, OLD.site_id, OLD.scope, OLD.started_by, OLD.started_at) THEN
    RAISE EXCEPTION 'An inventory keeps its organization, ID, site, scope, starter and start time.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'inventories_identity';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Each save of an inventory is its next version.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'inventories_version';
  END IF;
  IF NEW.state = 'finished' THEN
    NEW.finished_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER inventories_guard BEFORE UPDATE ON public.inventories
  FOR EACH ROW EXECUTE FUNCTION public.inventories_guard();
ALTER TABLE public.inventories ENABLE ALWAYS TRIGGER inventories_guard;

CREATE FUNCTION public.inventory_entries_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  parent_state text;
BEGIN
  SELECT i.state INTO parent_state FROM public.inventories i
  WHERE i.organization_id = NEW.organization_id AND i.id = NEW.inventory_id
  FOR SHARE;
  IF parent_state IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'Entries change only while their inventory is open.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'inventory_entries_open';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.organization_id, NEW.inventory_id, NEW.record_id, NEW.expected_location_id)
       IS DISTINCT FROM (OLD.organization_id, OLD.inventory_id, OLD.record_id, OLD.expected_location_id) THEN
      RAISE EXCEPTION 'An entry keeps its inventory, record and expected place.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'inventory_entries_identity';
    END IF;
    IF OLD.applied_at IS NOT NULL AND NEW.applied_at IS DISTINCT FROM OLD.applied_at THEN
      RAISE EXCEPTION 'Where an entry was found is written down once.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'inventory_entries_applied';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER inventory_entries_guard BEFORE INSERT OR UPDATE ON public.inventory_entries
  FOR EACH ROW EXECUTE FUNCTION public.inventory_entries_guard();
ALTER TABLE public.inventory_entries ENABLE ALWAYS TRIGGER inventory_entries_guard;
