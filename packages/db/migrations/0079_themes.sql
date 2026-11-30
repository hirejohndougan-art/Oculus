-- Installed themes and each site's theme settings (T-079a, D-135, on
-- D-132's theme format and D-025's who-does-what). Numbered 0079, reserved
-- for T-079 in docs/SPRINT.md above main's 0058 and every number reserved
-- on branches.
--
-- themes: the themes a system manager installed, one row per theme key,
-- for the whole install (D-025: themes are installed once and offered to
-- every site). `theme` is the JSON core's validateTheme accepted (D-132),
-- data only. `revision` counts installs of that key: installing a new
-- version of a theme replaces the row, as the next revision.
--
-- site_themes: one row per site that has chosen a theme: the theme's key and
-- the site's own adjustments (colours and fonts, core's
-- validateThemeAdjustments), kept apart from the theme so an update of the
-- theme never overwrites them (D-025). `version` counts changes (an edit
-- says which version it started from). A site's logo is T-079c's.
--
-- Nothing here is checked but its shape: the service checks every theme
-- and every site's colours whole (core's contrast check, D-027, D-132)
-- before it writes, under the theme row's lock, so an update of a theme and
-- a site's adjustment can't each pass alone and fail together.
--
-- The public reader (D-080) reads neither table (T-080 adds what the public
-- pages need). Neither holds anything secret: a site's look is public.

CREATE TABLE public.themes (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9-]{1,39}$'),
  revision integer NOT NULL CHECK (revision >= 1),
  theme jsonb NOT NULL
    CHECK (jsonb_typeof(theme) = 'object'),
  installed_by uuid NOT NULL REFERENCES public.users (id),
  installed_at timestamptz NOT NULL DEFAULT now(),
  CHECK (theme ->> 'format' = 'oculus-theme'),
  CHECK (theme ->> 'key' IS NOT DISTINCT FROM key)
);

CREATE TRIGGER zzzz_themes_keep_identity BEFORE UPDATE ON public.themes
  FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity('key');
ALTER TABLE public.themes ENABLE ALWAYS TRIGGER zzzz_themes_keep_identity;

CREATE TABLE public.site_themes (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  theme_key text NOT NULL REFERENCES public.themes (key),
  adjustments jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(adjustments) = 'object'),
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_themes_theme ON public.site_themes (theme_key);

CREATE TRIGGER zzzz_site_themes_keep_identity BEFORE UPDATE ON public.site_themes
  FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity('organization_id', 'site_id');
ALTER TABLE public.site_themes ENABLE ALWAYS TRIGGER zzzz_site_themes_keep_identity;

-- Every change is the next revision or version, so an edit's check can't
-- miss one (even by direct SQL as the writer); the first is always 1.
CREATE FUNCTION public.themes_next_revision() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.revision IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'A theme''s first install is revision 1.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'themes_next_revision';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.revision IS DISTINCT FROM OLD.revision + 1 THEN
    RAISE EXCEPTION 'A theme''s new install is its next revision.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'themes_next_revision';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER themes_next_revision BEFORE INSERT OR UPDATE ON public.themes
  FOR EACH ROW EXECUTE FUNCTION public.themes_next_revision();
ALTER TABLE public.themes ENABLE ALWAYS TRIGGER themes_next_revision;

CREATE FUNCTION public.site_themes_next_version() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'A site''s first theme settings are version 1.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'site_themes_next_version';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.version IS DISTINCT FROM OLD.version + 1 THEN
    RAISE EXCEPTION 'A site''s theme settings change is the next version.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'site_themes_next_version';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER site_themes_next_version BEFORE INSERT OR UPDATE ON public.site_themes
  FOR EACH ROW EXECUTE FUNCTION public.site_themes_next_version();
ALTER TABLE public.site_themes ENABLE ALWAYS TRIGGER site_themes_next_version;
