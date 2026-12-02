-- Which rights statements and licenses a site offers in the record editor
-- (T-112, D-223). Numbered 0270, reserved in docs/SPRINT.md.
--
-- site_rights_choices: one row per site that ever changed the setting:
-- `hidden`, the canonical URIs of the accepted rights (core's RIGHTS_TERMS)
-- the site's editors aren't offered; a version every change raises by 1,
-- who changed it and when. Never deleted. **A site with no row offers every
-- one.** Hiding a choice changes no record: a record that already has it
-- keeps it, and the editor still shows it on that record. Which URIs are
-- accepted is the service's check (core decides the list), so a newer
-- Oculus can add one without a migration; here only the shape is checked.
--
-- site_rights_choice_events: the change log, one row per change (who, when,
-- the hidden list, the version); insert only, never changed or emptied.
-- Shown in the audit trail as `site_rights_choices`.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_rights_choices (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  hidden text[] NOT NULL CHECK (array_position(hidden, NULL) IS NULL AND cardinality(hidden) <= 100),
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.site_rights_choices_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.changed_at < now() OR NEW.changed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change of a site''s rights choices is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_rights_choices_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A site''s first rights choices setting is version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_rights_choices_version';
    END IF;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id THEN
      RAISE EXCEPTION 'A rights choices setting never moves to another site.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_rights_choices_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every change of a site''s rights choices is the next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_rights_choices_version';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_rights_choices_step BEFORE INSERT OR UPDATE ON public.site_rights_choices
  FOR EACH ROW EXECUTE FUNCTION public.site_rights_choices_step();

CREATE TABLE public.site_rights_choice_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  site_id uuid NOT NULL,
  hidden text[] NOT NULL CHECK (array_position(hidden, NULL) IS NULL AND cardinality(hidden) <= 100),
  version integer NOT NULL CHECK (version >= 1),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_rights_choice_events_time
  ON public.site_rights_choice_events (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.site_rights_choice_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'site_rights_choice_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_rights_choice_events_check_new
  BEFORE INSERT ON public.site_rights_choice_events
  FOR EACH ROW EXECUTE FUNCTION public.site_rights_choice_events_check_new();

CREATE FUNCTION public.site_rights_choice_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'site_rights_choice_events_append_only';
END
$$;

CREATE TRIGGER site_rights_choice_events_append_only
  BEFORE UPDATE OR DELETE ON public.site_rights_choice_events
  FOR EACH ROW EXECUTE FUNCTION public.site_rights_choice_events_append_only();

CREATE TRIGGER site_rights_choice_events_no_truncate
  BEFORE TRUNCATE ON public.site_rights_choice_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.site_rights_choice_events_append_only();

ALTER TABLE public.site_rights_choices ENABLE ALWAYS TRIGGER site_rights_choices_step;
ALTER TABLE public.site_rights_choice_events ENABLE ALWAYS TRIGGER site_rights_choice_events_check_new;
ALTER TABLE public.site_rights_choice_events ENABLE ALWAYS TRIGGER site_rights_choice_events_append_only;
ALTER TABLE public.site_rights_choice_events ENABLE ALWAYS TRIGGER site_rights_choice_events_no_truncate;
