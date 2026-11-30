-- A site's own pages, live (T-084d1, D-161). Numbered 0100, reserved in
-- docs/SPRINT.md.
--
-- site_pages: one row per site whose pages were ever published: the
-- site's own pages (`{ pages: [...] }`) as core's validateSitePages accepts
-- them (checked whole by the service before it writes, and again when
-- read), a version every change raises by 1 (an edit names the version it
-- started from), who changed them and when. Never deleted (no pages is
-- `{"pages": []}`). Drafts are in site_design_drafts (0087, part `pages`);
-- this table is what the public pages draw at each page's address
-- (T-084d3), escaping every value and showing a record's image only while
-- the record is public on the site.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_pages (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  pages jsonb NOT NULL CHECK (jsonb_typeof(pages) = 'object'),
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.site_pages_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.changed_at < now() OR NEW.changed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change of pages is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_pages_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A site''s first pages are version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_pages_version';
    END IF;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id THEN
      RAISE EXCEPTION 'Pages never move to another site.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_pages_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every change of pages is the next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_pages_version';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_pages_step BEFORE INSERT OR UPDATE ON public.site_pages
  FOR EACH ROW EXECUTE FUNCTION public.site_pages_step();

ALTER TABLE public.site_pages ENABLE ALWAYS TRIGGER site_pages_step;
