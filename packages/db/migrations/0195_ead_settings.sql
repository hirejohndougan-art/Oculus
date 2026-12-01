-- An organization's EAD settings (S-071b, D-120): what every EAD file
-- written for it says about who made it. Aggregators such as TARO ask for
-- the agency and country codes in the header.
--
-- 1. The settings, on the organization's own row, as its time zone (0029)
--    and approval step (0120) are: each optional, each shaped as core's
--    `validateEadSettings` and the EAD 2002 schema ask (ISO 15511, ISO
--    3166-1 alpha-2, ISO 639-2b, ISO 15924; an agency code without a slash,
--    which no EAD attribute Oculus writes could carry), with a version that goes up by
--    one on every change, who changed them last and when. The writer
--    already may UPDATE organizations; the public reader reads none of it
--    (the public export reads it on the staff connection, like its list of
--    units).
ALTER TABLE public.organizations
  ADD COLUMN ead_agency_code text
    CONSTRAINT organizations_ead_agency_code
    CHECK (ead_agency_code ~ '^([A-Z]{2}|[a-zA-Z]|[a-zA-Z]{3,4})-[a-zA-Z0-9:-]{1,11}$'),
  ADD COLUMN ead_country_code text
    CONSTRAINT organizations_ead_country_code CHECK (ead_country_code ~ '^[A-Z]{2}$'),
  ADD COLUMN ead_agency_name text
    CONSTRAINT organizations_ead_agency_name
    CHECK (ead_agency_name <> '' AND char_length(ead_agency_name) <= 200
           AND ead_agency_name = btrim(ead_agency_name)
           AND ead_agency_name !~ '[[:cntrl:]]'),
  ADD COLUMN ead_language_name text
    CONSTRAINT organizations_ead_language_name
    CHECK (ead_language_name <> '' AND char_length(ead_language_name) <= 200
           AND ead_language_name = btrim(ead_language_name)
           AND ead_language_name !~ '[[:cntrl:]]'),
  ADD COLUMN ead_language_code text
    CONSTRAINT organizations_ead_language_code CHECK (ead_language_code ~ '^[a-z]{3}$'),
  ADD COLUMN ead_script_code text
    CONSTRAINT organizations_ead_script_code CHECK (ead_script_code ~ '^[A-Z][a-z]{3}$'),
  ADD COLUMN ead_settings_version integer NOT NULL DEFAULT 0
    CONSTRAINT organizations_ead_settings_version CHECK (ead_settings_version >= 0),
  ADD COLUMN ead_settings_changed_by uuid REFERENCES public.users (id),
  ADD COLUMN ead_settings_changed_at timestamptz,
  -- A language's codes come with its name (the EAD model's `label`).
  ADD CONSTRAINT organizations_ead_language_named
    CHECK (ead_language_name IS NOT NULL
           OR (ead_language_code IS NULL AND ead_script_code IS NULL));

-- 2. Every change in the change log: one row per change with the settings
--    after it, written by the database from the changed row (who:
--    ead_settings_changed_by, which the change must set; when: the
--    database's clock). Append-only.
CREATE TABLE public.ead_settings_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  version integer NOT NULL CHECK (version >= 1),
  agency_code text,
  country_code text,
  agency_name text,
  language_name text,
  language_code text,
  script_code text,
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT ead_settings_events_version UNIQUE (organization_id, version)
);

CREATE TRIGGER ead_settings_events_append_only
  BEFORE UPDATE OR DELETE ON public.ead_settings_events
  FOR EACH ROW EXECUTE FUNCTION public.stored_files_append_only();
CREATE TRIGGER ead_settings_events_no_truncate BEFORE TRUNCATE ON public.ead_settings_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.stored_files_append_only();
ALTER TABLE public.ead_settings_events ENABLE ALWAYS TRIGGER ead_settings_events_append_only;
ALTER TABLE public.ead_settings_events ENABLE ALWAYS TRIGGER ead_settings_events_no_truncate;

-- Before: a change of any setting takes the next version and names who made
-- it; the version never moves on its own.
CREATE FUNCTION public.organizations_check_ead_settings() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  changed boolean;
BEGIN
  changed := (NEW.ead_agency_code, NEW.ead_country_code, NEW.ead_agency_name,
              NEW.ead_language_name, NEW.ead_language_code, NEW.ead_script_code)
             IS DISTINCT FROM
             (OLD.ead_agency_code, OLD.ead_country_code, OLD.ead_agency_name,
              OLD.ead_language_name, OLD.ead_language_code, OLD.ead_script_code);
  IF changed THEN
    IF NEW.ead_settings_version <> OLD.ead_settings_version + 1 THEN
      RAISE EXCEPTION 'A change of the EAD settings takes the next version.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'organizations_ead_settings_step';
    END IF;
    IF NEW.ead_settings_changed_by IS NULL OR NEW.ead_settings_changed_at IS NULL
       OR NEW.ead_settings_changed_at IS NOT DISTINCT FROM OLD.ead_settings_changed_at THEN
      RAISE EXCEPTION 'A change of the EAD settings names who made it, and when.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'organizations_ead_settings_changed_by';
    END IF;
  ELSIF NEW.ead_settings_version <> OLD.ead_settings_version THEN
    RAISE EXCEPTION 'The EAD settings'' version changes only with them.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'organizations_ead_settings_step';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER organizations_check_ead_settings
  BEFORE UPDATE OF ead_agency_code, ead_country_code, ead_agency_name, ead_language_name,
                   ead_language_code, ead_script_code, ead_settings_version
  ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.organizations_check_ead_settings();
ALTER TABLE public.organizations ENABLE ALWAYS TRIGGER organizations_check_ead_settings;

-- After: the change in the log (as the owner: the writer has no privilege
-- on the log).
CREATE FUNCTION public.organizations_log_ead_settings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.ead_settings_version IS DISTINCT FROM OLD.ead_settings_version THEN
    INSERT INTO public.ead_settings_events (organization_id, version, agency_code, country_code,
      agency_name, language_name, language_code, script_code, changed_by, changed_at)
    VALUES (NEW.id, NEW.ead_settings_version, NEW.ead_agency_code, NEW.ead_country_code,
      NEW.ead_agency_name, NEW.ead_language_name, NEW.ead_language_code, NEW.ead_script_code,
      NEW.ead_settings_changed_by, NEW.ead_settings_changed_at);
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER organizations_log_ead_settings
  AFTER UPDATE OF ead_settings_version ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.organizations_log_ead_settings();
ALTER TABLE public.organizations ENABLE ALWAYS TRIGGER organizations_log_ead_settings;
