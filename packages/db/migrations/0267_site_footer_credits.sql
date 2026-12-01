-- "Powered by Oculus" in a public site's footer (T-108, D-218). Numbered
-- 0267, reserved in docs/SPRINT.md.
--
-- site_footer_credits: one row per site that ever changed the setting:
-- `shown` (the line is drawn), a version every change raises by 1, who
-- changed it and when. Never deleted. **A site with no row shows the line**:
-- on by default for new sites and for every site that already exists, with
-- nothing to copy (no row is written for them, so this migration changes no
-- existing table). It takes effect when saved (no design draft).
--
-- site_footer_credit_events: the change log, one row per change (who, when,
-- on or off, the version); insert only, never changed or emptied. Shown in
-- the audit trail as `site_footer_credit`.
--
-- public_site_footer_credit(org, site) is what the public host reads: true
-- or false, true when the site never changed it. The public reader can read
-- no table (D-080), so it is a SECURITY DEFINER function owned by the
-- migrating owner, search_path pinned, every name qualified, EXECUTE left to
-- PUBLIC (D-064), listed in roles.ts's PUBLIC_READER_FUNCTIONS. It returns
-- the boolean only, never who changed it or when.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_footer_credits (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  shown boolean NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.site_footer_credits_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.changed_at < now() OR NEW.changed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change of a site''s footer credit is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_footer_credits_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A site''s first footer credit setting is version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_footer_credits_version';
    END IF;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id THEN
      RAISE EXCEPTION 'A footer credit setting never moves to another site.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_footer_credits_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every change of a site''s footer credit is the next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_footer_credits_version';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_footer_credits_step BEFORE INSERT OR UPDATE ON public.site_footer_credits
  FOR EACH ROW EXECUTE FUNCTION public.site_footer_credits_step();

CREATE TABLE public.site_footer_credit_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  site_id uuid NOT NULL,
  shown boolean NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_footer_credit_events_time
  ON public.site_footer_credit_events (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.site_footer_credit_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'site_footer_credit_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_footer_credit_events_check_new
  BEFORE INSERT ON public.site_footer_credit_events
  FOR EACH ROW EXECUTE FUNCTION public.site_footer_credit_events_check_new();

CREATE FUNCTION public.site_footer_credit_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'site_footer_credit_events_append_only';
END
$$;

CREATE TRIGGER site_footer_credit_events_append_only
  BEFORE UPDATE OR DELETE ON public.site_footer_credit_events
  FOR EACH ROW EXECUTE FUNCTION public.site_footer_credit_events_append_only();

CREATE TRIGGER site_footer_credit_events_no_truncate
  BEFORE TRUNCATE ON public.site_footer_credit_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.site_footer_credit_events_append_only();

ALTER TABLE public.site_footer_credits ENABLE ALWAYS TRIGGER site_footer_credits_step;
ALTER TABLE public.site_footer_credit_events ENABLE ALWAYS TRIGGER site_footer_credit_events_check_new;
ALTER TABLE public.site_footer_credit_events ENABLE ALWAYS TRIGGER site_footer_credit_events_append_only;
ALTER TABLE public.site_footer_credit_events ENABLE ALWAYS TRIGGER site_footer_credit_events_no_truncate;

CREATE FUNCTION public.public_site_footer_credit(p_org uuid, p_site uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(
    (SELECT c.shown FROM public.site_footer_credits c
     WHERE c.organization_id = p_org AND c.site_id = p_site),
    true)
$$;
