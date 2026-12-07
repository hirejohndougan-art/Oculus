-- Containers: profiles and barcodes (T-133a, D-290; core: storage.ts).
--
-- STAFF ONLY, like the rest of storage (0047): the public reader (D-080) has
-- no privilege on anything here, and nothing public reads it.
--
-- storage_container_profiles: one row per container profile ("Hollinger
-- 15 x 10 x 5": a name and inside dimensions), the core ContainerProfile as
-- `definition`. Versioned like storage_locations (the version goes up by one
-- on every change, 0047's guard) and never deleted here (the writer has
-- INSERT and UPDATE only, roles.ts). Every save validates the organization's
-- whole storage in core first, profiles included, under the organization's
-- storage lock (storage.ts in packages/db).
--
-- A container's type, indicator, barcode, profile and a move's position
-- live in the existing rows' `definition` (core checks them). The barcode
-- is also unique here, ignoring case as core compares it, so two saves can
-- never give two containers one barcode.
--
-- Profile changes are in the change log (0058, D-117) as the subject
-- `container_profile`, keyed by the profile's ID, read like storage
-- locations' (the organization's, for whole-organization viewers).
--
-- Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.storage_container_profiles (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT storage_container_profiles_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text)
);

-- One container per barcode in an organization, ignoring case (core's
-- barcodeKey upper-cases; barcodes are ASCII letters, digits and . _ -).
CREATE UNIQUE INDEX storage_locations_barcode
  ON public.storage_locations (organization_id, upper(definition ->> 'barcode'))
  WHERE definition ? 'barcode';

-- 0047's guard, with the profiles' identity checked as the locations' is.
CREATE OR REPLACE FUNCTION public.storage_versioned_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'a new storage row starts at version 1' USING ERRCODE = 'OC081';
    END IF;
    NEW.updated_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id
     OR (TG_TABLE_NAME IN ('storage_locations', 'storage_container_profiles')
         AND (NEW.definition ->> 'id' <> OLD.definition ->> 'id')) THEN
    RAISE EXCEPTION 'a storage row''s identity never changes' USING ERRCODE = 'OC082';
  END IF;
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'a storage row''s version goes up by one on every change' USING ERRCODE = 'OC083';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER storage_container_profiles_guard
  BEFORE INSERT OR UPDATE ON public.storage_container_profiles
  FOR EACH ROW EXECUTE FUNCTION public.storage_versioned_guard();
ALTER TABLE public.storage_container_profiles
  ENABLE ALWAYS TRIGGER storage_container_profiles_guard;

-- The change log learns the new subject (0128's checks, one subject more).
ALTER TABLE public.definition_events DROP CONSTRAINT definition_events_subject_known;
ALTER TABLE public.definition_events ADD CONSTRAINT definition_events_subject_known
  CHECK (subject IN ('identifier_type', 'term', 'site', 'storage_levels', 'storage_location',
                     'dublin_core_mapping', 'system_settings', 'theme', 'site_theme',
                     'container_profile'));

CREATE TRIGGER definition_events_log AFTER INSERT OR UPDATE ON public.storage_container_profiles
  FOR EACH ROW EXECUTE FUNCTION public.definition_events_log('container_profile');
ALTER TABLE public.storage_container_profiles ENABLE ALWAYS TRIGGER definition_events_log;
