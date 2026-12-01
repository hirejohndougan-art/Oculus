-- A site's search and sharing settings (T-088c1, D-169). Numbered 0106,
-- reserved in docs/SPRINT.md.
--
-- site_search_settings: one row per site that ever saved them:
-- `{ indexing: "allow" | "ask_not", description }` as core's
-- validateSiteSearchSettings accepts it (checked whole by the service before
-- it writes, and again when read), a version every change raises by 1, who
-- changed it and when. Never deleted; a site with no row has the defaults
-- (indexed, no description). They take effect when saved (no design draft,
-- D-169).
--
-- public_site_search(org, site) is what the public host reads (T-088c2):
-- the two settings as a JSON object, or NULL before any were saved. The
-- public reader can read no table (D-080), so it is a SECURITY DEFINER
-- function owned by the migrating owner, search_path pinned, every name
-- qualified, EXECUTE left to PUBLIC (D-064), listed in roles.ts's
-- PUBLIC_READER_FUNCTIONS. It returns those two keys only: never who changed
-- them or when. Both are public by nature (they are written for visitors
-- and search engines).
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_search_settings (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.site_search_settings_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.changed_at < now() OR NEW.changed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change of a site''s search settings is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_search_settings_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A site''s first search settings are version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_search_settings_version';
    END IF;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id THEN
      RAISE EXCEPTION 'Search settings never move to another site.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_search_settings_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every change of a site''s search settings is the next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_search_settings_version';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_search_settings_step BEFORE INSERT OR UPDATE ON public.site_search_settings
  FOR EACH ROW EXECUTE FUNCTION public.site_search_settings_step();

ALTER TABLE public.site_search_settings ENABLE ALWAYS TRIGGER site_search_settings_step;

CREATE FUNCTION public.public_site_search(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object(
           'indexing', s.document -> 'indexing',
           'description', s.document -> 'description')
  FROM public.site_search_settings s
  WHERE s.organization_id = p_org AND s.site_id = p_site
$$;
