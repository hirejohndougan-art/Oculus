-- A public site's languages (T-139a4b, D-611). Built as 0446 (N2's range in
-- docs/SPRINT.md); renumbered 0592 by train-M3-18, above main's highest.
--
-- site_languages: one row per site that ever changed the setting: the
-- languages it offers its visitors (`offered`, in the order the switcher
-- lists them, one to twenty distinct tags in the form Oculus keeps them) and
-- the one shown when nothing else decides (`default_language`, one of them),
-- a version every change raises by 1, who changed it and when. Never
-- deleted. **A site with no row offers English alone**, so nothing is copied
-- for the sites that already exist. Which tags may be kept (those with a
-- catalog) is core's to decide; the database keeps only a tag's form.
-- It takes effect when saved (no design draft).
--
-- site_language_events: the change log, one row per change (who, when,
-- what was offered, the default, the version); insert only, never changed
-- or emptied. Shown in the audit trail as `site_languages`.
--
-- public_site_languages(org, site) is what the public host reads:
-- `{"offered": [...], "default": "…"}`, or NULL for a site that never
-- changed it. The public reader can read no table (D-080), so it is a
-- SECURITY DEFINER function owned by the migrating owner, search_path
-- pinned, every name qualified, EXECUTE left to PUBLIC (D-064), listed in
-- roles.ts's PUBLIC_READER_FUNCTIONS. Never who changed it or when.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE FUNCTION public.site_language_tags_ok(p_tags text[], p_default text)
RETURNS boolean
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p_tags IS NOT NULL
    AND pg_catalog.array_ndims(p_tags) = 1
    AND pg_catalog.cardinality(p_tags) BETWEEN 1 AND 20
    AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.unnest(p_tags) AS t(tag)
      WHERE t.tag IS NULL OR t.tag !~ '^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$')
    AND (SELECT pg_catalog.count(DISTINCT t.tag) FROM pg_catalog.unnest(p_tags) AS t(tag))
      = pg_catalog.cardinality(p_tags)
    AND p_default = ANY (p_tags)
$$;

CREATE TABLE public.site_languages (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  offered text[] NOT NULL,
  default_language text NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  CONSTRAINT site_languages_tags CHECK (public.site_language_tags_ok(offered, default_language))
);

CREATE FUNCTION public.site_languages_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.changed_at < now() OR NEW.changed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change of a site''s languages is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_languages_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A site''s first languages setting is version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_languages_version';
    END IF;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id THEN
      RAISE EXCEPTION 'A languages setting never moves to another site.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_languages_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every change of a site''s languages is the next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_languages_version';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_languages_step BEFORE INSERT OR UPDATE ON public.site_languages
  FOR EACH ROW EXECUTE FUNCTION public.site_languages_step();

CREATE TABLE public.site_language_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  site_id uuid NOT NULL,
  offered text[] NOT NULL,
  default_language text NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  CONSTRAINT site_language_events_tags
    CHECK (public.site_language_tags_ok(offered, default_language))
);

CREATE INDEX site_language_events_time
  ON public.site_language_events (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.site_language_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'site_language_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_language_events_check_new
  BEFORE INSERT ON public.site_language_events
  FOR EACH ROW EXECUTE FUNCTION public.site_language_events_check_new();

CREATE FUNCTION public.site_language_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'site_language_events_append_only';
END
$$;

CREATE TRIGGER site_language_events_append_only
  BEFORE UPDATE OR DELETE ON public.site_language_events
  FOR EACH ROW EXECUTE FUNCTION public.site_language_events_append_only();

CREATE TRIGGER site_language_events_no_truncate
  BEFORE TRUNCATE ON public.site_language_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.site_language_events_append_only();

ALTER TABLE public.site_languages ENABLE ALWAYS TRIGGER site_languages_step;
ALTER TABLE public.site_language_events ENABLE ALWAYS TRIGGER site_language_events_check_new;
ALTER TABLE public.site_language_events ENABLE ALWAYS TRIGGER site_language_events_append_only;
ALTER TABLE public.site_language_events ENABLE ALWAYS TRIGGER site_language_events_no_truncate;

CREATE FUNCTION public.public_site_languages(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT pg_catalog.jsonb_build_object('offered', pg_catalog.to_jsonb(l.offered),
                                       'default', l.default_language)
  FROM public.site_languages l
  WHERE l.organization_id = p_org AND l.site_id = p_site
$$;
