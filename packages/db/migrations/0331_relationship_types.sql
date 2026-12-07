-- Relationship types between records (T-155b1, D-318). Built as 0320; main
-- reached 0321 and then 0327 first, so it is 0331.
--
-- relationship_types: the organization's two-way kinds of link ("photographed"
-- and "photographed by"), each the core RelationshipType as `definition`.
-- A record_link value may name one (`relation`); core checks the name and the
-- record kinds at both ends wherever links are checked (record-checks.ts,
-- workflow.ts). Versioned (the version goes up by one on every change) and
-- never deleted here (the writer has INSERT and UPDATE only, roles.ts): a link
-- may name a type, so a type stays. Every change is in the change log
-- (0058, D-117) as the subject `relationship_type`, keyed by the type's key.
--
-- Read by the writer only: nothing public reads this table. A published
-- link's relation reaches public output only as the type's labels, through the
-- record's public view (T-155b3).
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.relationship_types (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,63}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, key),
  CONSTRAINT relationship_types_identity CHECK (
    definition ->> 'key' = key AND definition ->> 'organizationId' = organization_id::text)
);

-- Identity never changes; a version goes up by exactly one; the change is stamped now.
CREATE FUNCTION public.relationship_types_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new relationship type starts at version 1' USING ERRCODE = 'OC081';
    END IF;
    NEW.updated_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.key <> OLD.key THEN
    RAISE EXCEPTION 'a relationship type''s identity never changes' USING ERRCODE = 'OC082';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'a relationship type''s version goes up by one on every change'
      USING ERRCODE = 'OC083';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER relationship_types_guard BEFORE INSERT OR UPDATE ON public.relationship_types
  FOR EACH ROW EXECUTE FUNCTION public.relationship_types_guard();
ALTER TABLE public.relationship_types ENABLE ALWAYS TRIGGER relationship_types_guard;

-- The change log learns the new subject (0306's checks, one subject more).
ALTER TABLE public.definition_events DROP CONSTRAINT definition_events_subject_known;
ALTER TABLE public.definition_events ADD CONSTRAINT definition_events_subject_known
  CHECK (subject IN ('identifier_type', 'term', 'site', 'storage_levels', 'storage_location',
                     'dublin_core_mapping', 'system_settings', 'theme', 'site_theme',
                     'container_profile', 'relationship_type'));

-- 0128's logging function, with the relationship type keyed by its key.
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
           WHEN 'relationship_type' THEN new_row ->> 'key'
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

CREATE TRIGGER definition_events_log AFTER INSERT OR UPDATE ON public.relationship_types
  FOR EACH ROW EXECUTE FUNCTION public.definition_events_log('relationship_type');
ALTER TABLE public.relationship_types ENABLE ALWAYS TRIGGER definition_events_log;
