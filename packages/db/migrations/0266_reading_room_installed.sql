-- Reading Room always installed (T-110b, D-217; John, 2026-12-01 11:01 CT),
-- on 0079's themes table (D-135) and 0128's change log (D-144).
--
-- Reading Room is the default theme: a site with no theme chosen draws with
-- it (T-081c), and every install has it installed. First-time setup installs
-- it on a new install (first-setup.ts); this file installs it on an existing
-- one, the one that has people. A new database migrated before setup has
-- none yet, so nothing is written here and setup still finds the database
-- empty (S-080's check).
--
-- * installed_by may be NULL: installed by Oculus itself, not by a person.
--   The change-log row says "system:oculus".
-- * Installed once: a key already installed (a system manager's own install
--   of Reading Room, T-081c, at any revision) is left exactly as it is, so
--   running this again, or after such an install, changes nothing.
-- * The theme is core's starter, byte for byte as JSON
--   (packages/core/src/starter-themes.ts; reading-room-installed.test.ts
--   checks the two are the same). A newer version installs later as any
--   theme update does (D-135), never overwriting a site's own changes.
-- * The default can't be removed: a DELETE of its row, or a TRUNCATE of the
--   table, is refused. (Nothing in Oculus deletes a theme; the writer has no
--   DELETE or TRUNCATE here, so this holds against direct SQL too.)
--
-- The whole file can run again on the same database and changes nothing
-- (the tests run it twice).

ALTER TABLE public.themes ALTER COLUMN installed_by DROP NOT NULL;

SELECT pg_catalog.set_config('oculus.actor', 'system:oculus', true);

INSERT INTO public.themes (key, revision, theme, installed_by)
SELECT 'reading-room', 1, $theme${"format":"oculus-theme","formatVersion":1,"version":"1.0.0","license":"MIT","key":"reading-room","name":"Reading Room","description":"The archive's default: calm grey, an orange accent, clear type.","colors":{"page":"#e5e9ef","surface":"#ffffff","text":"#3a3a3a","heading":"#111111","muted":"#4a5056","accent":"#f0792d","onAccent":"#1a1a1a","highlight":"#8a4310","link":"#1d4f73","border":"#d7dce2","inputBorder":"#767f88","inputBackground":"#ffffff","headerBackground":"#3c3c3c","headerText":"#ffffff","headerTitle":"#ffffff","footerBackground":"#3c3c3c","footerText":"#c9cdd1","placeholderBackground":"#c9d0d8","placeholderText":"#3c434b"},"fonts":{"heading":"roboto","body":"open-sans","mono":"system-mono"},"text":{"baseSize":16,"headingWeight":700,"headingCase":"none","navigationCase":"none"},"shape":{"corner":6,"borderWidth":1,"shadow":"none","spacing":"regular"},"header":{"style":"bar","rule":"none"},"footer":{"rule":"none"},"layouts":{"item":"side","collection":"list","findingAid":"tree","search":"list","entity":"side","notFound":"standard","restricted":"standard","password":"standard"}}$theme$::jsonb, NULL
WHERE EXISTS (SELECT 1 FROM public.users)
ON CONFLICT (key) DO NOTHING;

SELECT pg_catalog.set_config('oculus.actor', '', true);

CREATE OR REPLACE FUNCTION public.themes_keep_default() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' OR OLD.key = 'reading-room' THEN
    RAISE EXCEPTION 'Reading Room is the default theme and can''t be removed.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'themes_keep_default';
  END IF;
  RETURN OLD;
END
$$;
DROP TRIGGER IF EXISTS themes_keep_default ON public.themes;
CREATE TRIGGER themes_keep_default BEFORE DELETE ON public.themes
  FOR EACH ROW EXECUTE FUNCTION public.themes_keep_default();
DROP TRIGGER IF EXISTS themes_keep_default_truncate ON public.themes;
CREATE TRIGGER themes_keep_default_truncate BEFORE TRUNCATE ON public.themes
  FOR EACH STATEMENT EXECUTE FUNCTION public.themes_keep_default();
ALTER TABLE public.themes ENABLE ALWAYS TRIGGER themes_keep_default;
ALTER TABLE public.themes ENABLE ALWAYS TRIGGER themes_keep_default_truncate;
