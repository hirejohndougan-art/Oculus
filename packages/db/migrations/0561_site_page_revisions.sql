-- Revisions of builder pages (T-131c2, D-247). Renumbered 0561 by train-M3-8 (built as 0512), in N13's
-- round 3 range (docs/SPRINT.md).
--
-- site_page_revisions: each builder page's layout as it was published, one
-- row per page and publish that changed it (core's changedBuilderPages),
-- numbered from 1 per page; the service keeps the last 50 a page and
-- deletes older ones in the same transaction. `layout` is checked by core
-- before it is written and again when read. A page taken off the site
-- keeps its revisions (its ID may come back with a restore of the pages).
--
-- site_page_revision_events: the change log of restoring a revision into
-- the pages' draft (who, when, which page and revision); insert only, never
-- changed or emptied. Publishing is already logged (site_design_publications).
--
-- Neither is read by the public host: revisions are staff-only.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_page_revisions (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  page_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision >= 1),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  layout jsonb NOT NULL CHECK (jsonb_typeof(layout) = 'object'),
  published_by uuid NOT NULL REFERENCES public.users (id),
  published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, page_id, revision),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

-- A revision is what was published: written once, never changed (only the
-- oldest are deleted when a page passes its limit).
CREATE FUNCTION public.site_page_revisions_fixed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'A revision is never changed.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_page_revisions_fixed';
END
$$;

CREATE TRIGGER site_page_revisions_fixed BEFORE UPDATE ON public.site_page_revisions
  FOR EACH ROW EXECUTE FUNCTION public.site_page_revisions_fixed();

CREATE TABLE public.site_page_revision_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  site_id uuid NOT NULL,
  page_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision >= 1),
  action text NOT NULL CONSTRAINT site_page_revision_events_action_known
    CHECK (action IN ('restored')),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_page_revision_events_time
  ON public.site_page_revision_events (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.site_page_revision_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'site_page_revision_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_page_revision_events_check_new
  BEFORE INSERT ON public.site_page_revision_events
  FOR EACH ROW EXECUTE FUNCTION public.site_page_revision_events_check_new();

CREATE FUNCTION public.site_page_revision_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'site_page_revision_events_append_only';
END
$$;

CREATE TRIGGER site_page_revision_events_append_only
  BEFORE UPDATE OR DELETE ON public.site_page_revision_events
  FOR EACH ROW EXECUTE FUNCTION public.site_page_revision_events_append_only();

CREATE TRIGGER site_page_revision_events_no_truncate
  BEFORE TRUNCATE ON public.site_page_revision_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.site_page_revision_events_append_only();

ALTER TABLE public.site_page_revisions ENABLE ALWAYS TRIGGER site_page_revisions_fixed;
ALTER TABLE public.site_page_revision_events ENABLE ALWAYS TRIGGER site_page_revision_events_check_new;
ALTER TABLE public.site_page_revision_events ENABLE ALWAYS TRIGGER site_page_revision_events_append_only;
ALTER TABLE public.site_page_revision_events ENABLE ALWAYS TRIGGER site_page_revision_events_no_truncate;
