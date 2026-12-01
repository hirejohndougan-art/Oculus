-- A site's menus, live (T-084c, D-159). Numbered 0157, reserved in
-- docs/SPRINT.md.
--
-- site_menus: one row per site whose menus were ever published: the main
-- and footer menus as core's validateSiteMenus accepts them (checked whole
-- by the service before it writes), a version every change raises by 1
-- (an edit names the version it started from), who changed them and when.
-- Never deleted (an empty menu is `[]`). Drafts are in
-- site_design_drafts (0156, part `menus`); this table is what the public
-- pages draw (T-080), escaping every label and showing a record only while
-- it is public on the site.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_menus (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  menus jsonb NOT NULL CHECK (jsonb_typeof(menus) = 'object'),
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.site_menus_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.changed_at < now() OR NEW.changed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change of menus is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_menus_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A site''s first menus are version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_menus_version';
    END IF;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id THEN
      RAISE EXCEPTION 'Menus never move to another site.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_menus_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every change of menus is the next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_menus_version';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_menus_step BEFORE INSERT OR UPDATE ON public.site_menus
  FOR EACH ROW EXECUTE FUNCTION public.site_menus_step();

ALTER TABLE public.site_menus ENABLE ALWAYS TRIGGER site_menus_step;
