-- Each site keeps its own storage (S-3540, D-1508; John, 2026-12-31: "Each
-- site manages its own storage. It doesn't overlap"; amends D-115).
--
-- A location names its site in its definition (core: StorageLocation.siteId);
-- `site_id` is generated from it, with a foreign key. A new or changed
-- location must have one, and it never changes. Levels and container
-- profiles stay the organization's.
--
-- Places already stored get a site by whole tree (a room with everything in
-- it), so none is split from the place it sits in: the site most of the
-- records now in the tree belong to; for a tree with none, the site most
-- records in all the organization's storage belong to; else its first site.
-- No record is moved: one in a place given to another site stays there until
-- someone moves it. Versions, dates and the change log stay as they were.
--
-- A move can't take a record into another site's place, except back to a
-- place it has already been in (a loan or a treatment ending).
-- Triggers are ENABLE ALWAYS (D-067).

ALTER TABLE public.storage_locations DISABLE TRIGGER storage_locations_guard;
ALTER TABLE public.storage_locations DISABLE TRIGGER definition_events_log;

WITH RECURSIVE tree (organization_id, root, id) AS (
  SELECT organization_id, id, id FROM public.storage_locations
  WHERE definition ->> 'parentId' IS NULL
  UNION ALL
  SELECT l.organization_id, t.root, l.id
  FROM public.storage_locations l
  JOIN tree t ON t.organization_id = l.organization_id AND t.id = (l.definition ->> 'parentId')::uuid
), now_in AS (
  SELECT DISTINCT ON (m.organization_id, m.record_id)
         m.organization_id, m.record_id, m.location_id
  FROM public.storage_moves m
  ORDER BY m.organization_id, m.record_id, m.definition ->> 'movedOn' DESC, m.recorded_at DESC, m.id
), held AS (
  SELECT t.organization_id, t.root, r.site_id, count(*) AS n
  FROM now_in w
  JOIN tree t ON t.organization_id = w.organization_id AND t.id = w.location_id
  JOIN public.records r ON r.organization_id = w.organization_id AND r.id = w.record_id
  WHERE r.site_id IS NOT NULL
  GROUP BY 1, 2, 3
), tree_site AS (
  SELECT DISTINCT ON (organization_id, root) organization_id, root, site_id
  FROM held ORDER BY organization_id, root, n DESC, site_id
), usual_site AS (
  SELECT DISTINCT ON (s.organization_id) s.organization_id, s.id AS site_id
  FROM public.sites s
  LEFT JOIN (SELECT organization_id, site_id, sum(n) AS n FROM held GROUP BY 1, 2) h
    ON h.organization_id = s.organization_id AND h.site_id = s.id
  ORDER BY s.organization_id, coalesce(h.n, 0) DESC, s.created_at, s.id
)
UPDATE public.storage_locations l
SET definition = l.definition
  || jsonb_build_object('siteId', coalesce(ts.site_id, u.site_id)::text)
FROM tree t
JOIN usual_site u ON u.organization_id = t.organization_id
LEFT JOIN tree_site ts ON ts.organization_id = t.organization_id AND ts.root = t.root
WHERE l.organization_id = t.organization_id AND l.id = t.id;

ALTER TABLE public.storage_locations ENABLE ALWAYS TRIGGER storage_locations_guard;
ALTER TABLE public.storage_locations ENABLE ALWAYS TRIGGER definition_events_log;

ALTER TABLE public.storage_locations
  ADD COLUMN site_id uuid GENERATED ALWAYS AS ((definition ->> 'siteId')::uuid) STORED;
ALTER TABLE public.storage_locations
  ADD CONSTRAINT storage_locations_site FOREIGN KEY (organization_id, site_id)
    REFERENCES public.sites (organization_id, id),
  ADD CONSTRAINT storage_locations_site_given CHECK (site_id IS NOT NULL);
CREATE INDEX storage_locations_site_id ON public.storage_locations (organization_id, site_id);

-- A location's site never changes.
CREATE FUNCTION public.storage_locations_keep_site() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.definition ->> 'siteId' IS DISTINCT FROM OLD.definition ->> 'siteId' THEN
    RAISE EXCEPTION 'a storage location''s site never changes' USING ERRCODE = 'OC082';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER storage_locations_keep_site BEFORE UPDATE ON public.storage_locations
  FOR EACH ROW EXECUTE FUNCTION public.storage_locations_keep_site();
ALTER TABLE public.storage_locations ENABLE ALWAYS TRIGGER storage_locations_keep_site;

CREATE FUNCTION public.storage_moves_same_site() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  moved uuid := (NEW.definition ->> 'recordId')::uuid;
  place uuid := (NEW.definition ->> 'locationId')::uuid;
BEGIN
  IF EXISTS (
       SELECT 1 FROM public.records r
       JOIN public.storage_locations l ON l.organization_id = r.organization_id AND l.id = place
       WHERE r.organization_id = NEW.organization_id AND r.id = moved
         AND r.site_id <> l.site_id)
     AND NOT EXISTS (
       SELECT 1 FROM public.storage_moves m
       WHERE m.organization_id = NEW.organization_id AND m.record_id = moved
         AND m.location_id = place) THEN
    RAISE EXCEPTION 'a record goes only into its own site''s storage'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'storage_moves_same_site';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER storage_moves_same_site BEFORE INSERT ON public.storage_moves
  FOR EACH ROW EXECUTE FUNCTION public.storage_moves_same_site();
ALTER TABLE public.storage_moves ENABLE ALWAYS TRIGGER storage_moves_same_site;
