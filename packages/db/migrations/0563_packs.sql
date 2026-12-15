-- Installed widget and section packs (T-123b, D-283, D-518). One row per
-- pack key, for the whole install (D-025: system managers install packs
-- once; each site's managers later choose which its builder offers).
-- `pack` is the JSON core's validatePack accepted (data only: the page
-- builder's own widgets and the theme's tokens, no markup, no addresses,
-- no IDs). `sha256` is the file's own SHA-256 as installed, for the change
-- log and the directory (T-123c). `revision` counts installs of that key:
-- installing a new version replaces the row, as the next revision.
--
-- Nothing here checks a pack but its shape: the service checks every pack
-- whole (core's validatePack: the layout document's check and the
-- accessibility check) before it writes.
--
-- Every install is in the change log (0058, D-117) as the subject `pack`,
-- keyed by the pack's key, with no organization (read by system managers
-- only, as installed themes are). The log keeps the key, name, version,
-- SHA-256 and revision, not the pack's whole JSON (up to 256 KB).
--
-- Nothing public reads this table: a preset reaches a public page only
-- after it is copied into a page's draft and published (D-283).
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.packs (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9-]{1,39}$'),
  revision integer NOT NULL CHECK (revision >= 1),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  version text NOT NULL CHECK (version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  pack jsonb NOT NULL CHECK (jsonb_typeof(pack) = 'object'),
  installed_by uuid NOT NULL REFERENCES public.users (id),
  installed_at timestamptz NOT NULL DEFAULT now(),
  CHECK (pack ->> 'format' = 'oculus-pack'),
  CHECK (pack ->> 'key' IS NOT DISTINCT FROM key),
  CHECK (pack ->> 'name' IS NOT DISTINCT FROM name),
  CHECK (pack ->> 'version' IS NOT DISTINCT FROM version)
);

CREATE TRIGGER zzzz_packs_keep_identity BEFORE UPDATE ON public.packs
  FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity('key');
ALTER TABLE public.packs ENABLE ALWAYS TRIGGER zzzz_packs_keep_identity;

-- Every install is the next revision, so an update's check can't miss one
-- (even by direct SQL as the writer); the first is always 1.
CREATE FUNCTION public.packs_next_revision() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.revision IS DISTINCT FROM 1 THEN
      RAISE EXCEPTION 'A pack''s first install is revision 1.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'packs_next_revision';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.revision IS DISTINCT FROM OLD.revision + 1 THEN
    RAISE EXCEPTION 'A pack''s new install is its next revision.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'packs_next_revision';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER packs_next_revision BEFORE INSERT OR UPDATE ON public.packs
  FOR EACH ROW EXECUTE FUNCTION public.packs_next_revision();
ALTER TABLE public.packs ENABLE ALWAYS TRIGGER packs_next_revision;

-- The change log learns the new subject (0331's checks, one subject more),
-- with no organization, as installed themes (0128's shape check).
ALTER TABLE public.definition_events DROP CONSTRAINT definition_events_subject_known;
ALTER TABLE public.definition_events ADD CONSTRAINT definition_events_subject_known
  CHECK (subject IN ('identifier_type', 'term', 'site', 'storage_levels', 'storage_location',
                     'dublin_core_mapping', 'system_settings', 'theme', 'site_theme',
                     'container_profile', 'relationship_type', 'pack'));
ALTER TABLE public.definition_events DROP CONSTRAINT definition_events_shape;
ALTER TABLE public.definition_events ADD CONSTRAINT definition_events_shape CHECK (
  (action = 'created') = (before IS NULL)
  AND (subject IN ('system_settings', 'theme', 'pack')) = (organization_id IS NULL)
  AND (subject IN ('storage_levels', 'system_settings')) = (subject_key IS NULL));

-- 0331's logging function, with the pack keyed by its key and its whole
-- JSON left out of the log (`pack` joins the noise: its name, version,
-- SHA-256 and revision are columns of their own).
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
  who text;
  given text := current_setting('oculus.actor', true);
  by_id text := coalesce(new_row ->> 'updated_by', new_row ->> 'changed_by',
                         new_row ->> 'installed_by');
  key text;
BEGIN
  IF subject = 'pack' THEN
    -- A pack's version is its own (kept); its JSON is left out.
    noise := ARRAY['installed_at', 'installed_by', 'pack'];
  END IF;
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
           WHEN 'relationship_type' THEN new_row ->> 'key'
           WHEN 'pack' THEN new_row ->> 'key'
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
CREATE TRIGGER definition_events_log AFTER INSERT OR UPDATE ON public.packs
  FOR EACH ROW EXECUTE FUNCTION public.definition_events_log('pack');
ALTER TABLE public.packs ENABLE ALWAYS TRIGGER definition_events_log;
