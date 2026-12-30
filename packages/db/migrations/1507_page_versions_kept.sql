-- A page's version is never one it had before it was taken off (S-1938).
--
-- 1450 keeps the versions of a site's design drafts from starting again. A
-- page, global block or exhibit (1040) has a version of its own, and its row
-- goes when it is taken off the site or, never published, thrown away. Put
-- back with the same ID, by an old screen, an Undo or the connector, it was
-- version 1 again: whoever still had the earlier version 1 open could save
-- over it unseen, and an exhibit's tag, made from these versions, could match
-- another draft and publish it.
--
-- site_page_part_versions keeps the last version each deleted one had. Put
-- back, it goes on from there: its version is set by the trigger, whatever
-- is asked for. One put back while it is being deleted is refused, to be
-- tried again (the service does).

CREATE TABLE public.site_page_part_versions (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL,
  last_version integer NOT NULL CHECK (last_version >= 1),
  PRIMARY KEY (organization_id, site_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

-- After site_page_parts_step (triggers run by name), which refuses a version
-- of the caller's.
CREATE FUNCTION public.site_page_parts_version() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.version := 1 + coalesce((
    SELECT v.last_version FROM public.site_page_part_versions v
    WHERE v.organization_id = NEW.organization_id AND v.site_id = NEW.site_id
      AND v.id = NEW.id), 0);
  RETURN NEW;
END
$$;

CREATE FUNCTION public.site_page_parts_remember() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO public.site_page_part_versions AS v
      (organization_id, site_id, id, last_version)
    VALUES (OLD.organization_id, OLD.site_id, OLD.id, OLD.version)
    ON CONFLICT (organization_id, site_id, id) DO UPDATE
      SET last_version = greatest(v.last_version, EXCLUDED.last_version);
  ELSIF EXISTS (
    SELECT 1 FROM public.site_page_part_versions v
    WHERE v.organization_id = NEW.organization_id AND v.site_id = NEW.site_id
      AND v.id = NEW.id AND v.last_version >= NEW.version) THEN
    RAISE EXCEPTION 'This was being taken off the site at the same moment.'
      USING ERRCODE = 'serialization_failure';
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER site_page_parts_version BEFORE INSERT ON public.site_page_parts
  FOR EACH ROW EXECUTE FUNCTION public.site_page_parts_version();
CREATE TRIGGER site_page_parts_remember AFTER INSERT OR DELETE ON public.site_page_parts
  FOR EACH ROW EXECUTE FUNCTION public.site_page_parts_remember();
ALTER TABLE public.site_page_parts ENABLE ALWAYS TRIGGER site_page_parts_version;
ALTER TABLE public.site_page_parts ENABLE ALWAYS TRIGGER site_page_parts_remember;
