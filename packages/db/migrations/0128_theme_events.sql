-- Theme changes in the change log (S-073, D-144; on T-079a's 0079 and
-- D-135). Built as 0083; renumbered 0128 at its review (main had passed 0083).
--
-- 0079 keeps only the last who and when on a theme's row and on a site's
-- theme settings. Now each install of a theme (a new theme or the next
-- revision) and each change of a site's theme settings writes a
-- definition_events row (0058, D-117) in the same transaction, by the same
-- logging trigger as every other definition:
--
--   theme        the install's: no organization (themes are installed once
--                for every site, D-025), the theme's key, read by system
--                managers only, as the System settings;
--   site_theme   the organization's, keyed by the site's ID, read by whole-
--                organization viewers and by those who see the site's
--                records, as the site's own renames.
--
-- The trigger function is 0058's with the themes' "by" column
-- (installed_by) and time (installed_at) read like the others, and their
-- keys; the revision of an install is kept, so installing the same theme
-- again is a row of its own.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

ALTER TABLE public.definition_events DROP CONSTRAINT definition_events_subject_known;
ALTER TABLE public.definition_events ADD CONSTRAINT definition_events_subject_known
  CHECK (subject IN ('identifier_type', 'term', 'site', 'storage_levels', 'storage_location',
                     'dublin_core_mapping', 'system_settings', 'theme', 'site_theme'));
ALTER TABLE public.definition_events DROP CONSTRAINT definition_events_shape;
ALTER TABLE public.definition_events ADD CONSTRAINT definition_events_shape CHECK (
  (action = 'created') = (before IS NULL)
  AND (subject IN ('system_settings', 'theme')) = (organization_id IS NULL)
  AND (subject IN ('storage_levels', 'system_settings')) = (subject_key IS NULL));

CREATE OR REPLACE FUNCTION public.definition_events_log() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  subject text := TG_ARGV[0];
  old_row jsonb;
  new_row jsonb := to_jsonb(NEW);
  noise text[] := ARRAY['organization_id', 'created_at', 'updated_at', 'changed_at',
                        'updated_by', 'changed_by', 'singleton', 'version',
                        'installed_at', 'installed_by'];
  given text := current_setting('oculus.actor', true);
  who text;
  by_id text := coalesce(new_row ->> 'updated_by', new_row ->> 'changed_by',
                         new_row ->> 'installed_by');
  key text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    old_row := to_jsonb(OLD);
    IF (old_row - noise) = (new_row - noise) THEN
      RETURN NULL;
    END IF;
  END IF;
  IF given IS NOT NULL AND given <> '' THEN
    who := given;
  ELSIF by_id IS NOT NULL THEN
    who := 'user:' || by_id;
  END IF;
  key := CASE subject
           WHEN 'identifier_type' THEN new_row ->> 'key'
           WHEN 'dublin_core_mapping' THEN new_row ->> 'template_key'
           WHEN 'theme' THEN new_row ->> 'key'
           WHEN 'site_theme' THEN new_row ->> 'site_id'
           WHEN 'storage_levels' THEN NULL
           WHEN 'system_settings' THEN NULL
           ELSE new_row ->> 'id'
         END;
  INSERT INTO public.definition_events
    (organization_id, actor, subject, subject_key, action, before, after)
  VALUES ((new_row ->> 'organization_id')::uuid, who, subject, key,
          CASE TG_OP WHEN 'INSERT' THEN 'created' ELSE 'changed' END,
          old_row - noise, new_row - noise);
  RETURN NULL;
END
$$;

CREATE TRIGGER definition_events_log AFTER INSERT OR UPDATE ON public.themes
  FOR EACH ROW EXECUTE FUNCTION public.definition_events_log('theme');
CREATE TRIGGER definition_events_log AFTER INSERT OR UPDATE ON public.site_themes
  FOR EACH ROW EXECUTE FUNCTION public.definition_events_log('site_theme');
ALTER TABLE public.themes ENABLE ALWAYS TRIGGER definition_events_log;
ALTER TABLE public.site_themes ENABLE ALWAYS TRIGGER definition_events_log;
