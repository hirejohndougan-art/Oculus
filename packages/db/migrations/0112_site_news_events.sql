-- A site's news posts and events (T-088j1, D-176). Numbered 0112, reserved
-- in docs/SPRINT.md.
--
-- One row per post or event, its content one document as core's
-- validateNewsPost / validateSiteEvent accept it (checked whole by the
-- service before it writes, and again when read), beside the columns the
-- lists sort and filter by. Each is a draft or published (`state`); the
-- public pages (T-088j2) read published ones only, through a function of
-- their own. A version every change raises by 1 (an edit names the version
-- it started from), who changed it and when. Posts and events may be
-- deleted by the site's managers.
--
-- `imported_from` (events only) is where an imported copy came from
-- (T-088j3, D-028): set by the service, never by what a person sends.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_news_posts (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL CONSTRAINT site_news_posts_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  slug text NOT NULL CONSTRAINT site_news_posts_slug
    CHECK (char_length(slug) <= 80 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  dated date NOT NULL,
  state text NOT NULL CONSTRAINT site_news_posts_state CHECK (state IN ('draft', 'published')),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT site_news_posts_slug_unique UNIQUE (organization_id, site_id, slug),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_news_posts_by_site ON public.site_news_posts (organization_id, site_id, dated);

CREATE TABLE public.site_events (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL CONSTRAINT site_events_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  state text NOT NULL CONSTRAINT site_events_state CHECK (state IN ('draft', 'published')),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  imported_from jsonb CONSTRAINT site_events_imported_from
    CHECK (imported_from IS NULL OR jsonb_typeof(imported_from) = 'object'),
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT site_events_span CHECK (ends_at > starts_at),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_events_by_site ON public.site_events (organization_id, site_id, starts_at);

-- Both tables' rows: version 1 first, then each change the next; never
-- moved to another site; stamped when made; created_at and where an import
-- came from never change.
CREATE FUNCTION public.site_news_events_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.changed_at < now() OR NEW.changed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_news_events_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A new post or event is version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_news_events_version';
    END IF;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id
       OR NEW.id <> OLD.id OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION 'A post or event never moves to another site.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_news_events_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every change of a post or event is the next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_news_events_version';
    END IF;
    IF TG_TABLE_NAME = 'site_events'
       AND (to_jsonb(NEW) -> 'imported_from') IS DISTINCT FROM (to_jsonb(OLD) -> 'imported_from') THEN
      RAISE EXCEPTION 'Where an imported event came from never changes.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_events_imported_from_fixed';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_news_posts_step BEFORE INSERT OR UPDATE ON public.site_news_posts
  FOR EACH ROW EXECUTE FUNCTION public.site_news_events_step();
CREATE TRIGGER site_events_step BEFORE INSERT OR UPDATE ON public.site_events
  FOR EACH ROW EXECUTE FUNCTION public.site_news_events_step();
ALTER TABLE public.site_news_posts ENABLE ALWAYS TRIGGER site_news_posts_step;
ALTER TABLE public.site_events ENABLE ALWAYS TRIGGER site_events_step;
