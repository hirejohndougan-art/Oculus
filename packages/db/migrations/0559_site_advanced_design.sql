-- "Advanced design" for a public site's page builder (T-131f, D-247).
-- Built as 0510 in N13's round 3 range (docs/SPRINT.md); renumbered 0559 by train-M3-8.
--
-- site_advanced_designs: one row per site that ever changed the setting:
-- `enabled` (the builder offers custom colours, sizes and spacing outside
-- the site's theme, each checked and warned about), a version every change
-- raises by 1, who changed it and when. Never deleted. **A site with no row
-- has it off**: the builder is locked to the theme by default (John's
-- decision 2), so this migration changes no existing table. It takes effect
-- when saved (no design draft). Only system managers change it (the service
-- decides).
--
-- site_advanced_design_events: the change log, one row per change (who,
-- when, on or off, the version); insert only, never changed or emptied.
-- Shown in the audit trail as `site_advanced_design`.
--
-- The public host never reads it: pages are drawn from their checked
-- layouts whatever the setting (D-247).
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_advanced_designs (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  enabled boolean NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.site_advanced_designs_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.changed_at < now() OR NEW.changed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change of a site''s Advanced design setting is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_advanced_designs_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A site''s first Advanced design setting is version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_advanced_designs_version';
    END IF;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id THEN
      RAISE EXCEPTION 'An Advanced design setting never moves to another site.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_advanced_designs_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every change of a site''s Advanced design setting is the next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_advanced_designs_version';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_advanced_designs_step BEFORE INSERT OR UPDATE ON public.site_advanced_designs
  FOR EACH ROW EXECUTE FUNCTION public.site_advanced_designs_step();

CREATE TABLE public.site_advanced_design_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  site_id uuid NOT NULL,
  enabled boolean NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_advanced_design_events_time
  ON public.site_advanced_design_events (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.site_advanced_design_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'site_advanced_design_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_advanced_design_events_check_new
  BEFORE INSERT ON public.site_advanced_design_events
  FOR EACH ROW EXECUTE FUNCTION public.site_advanced_design_events_check_new();

CREATE FUNCTION public.site_advanced_design_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'site_advanced_design_events_append_only';
END
$$;

CREATE TRIGGER site_advanced_design_events_append_only
  BEFORE UPDATE OR DELETE ON public.site_advanced_design_events
  FOR EACH ROW EXECUTE FUNCTION public.site_advanced_design_events_append_only();

CREATE TRIGGER site_advanced_design_events_no_truncate
  BEFORE TRUNCATE ON public.site_advanced_design_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.site_advanced_design_events_append_only();

ALTER TABLE public.site_advanced_designs ENABLE ALWAYS TRIGGER site_advanced_designs_step;
ALTER TABLE public.site_advanced_design_events ENABLE ALWAYS TRIGGER site_advanced_design_events_check_new;
ALTER TABLE public.site_advanced_design_events ENABLE ALWAYS TRIGGER site_advanced_design_events_append_only;
ALTER TABLE public.site_advanced_design_events ENABLE ALWAYS TRIGGER site_advanced_design_events_no_truncate;
