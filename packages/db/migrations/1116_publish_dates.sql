-- Publishing on a set date and time (T-207m, D-1081): a site manager sets
-- it for one exhibit or for the site's own design, and the background job
-- publishes with every check a hand publish has.
--
-- site_publish_dates: one row each time a date is set. `owner_id` is the
-- site's own ID for its design, or an exhibit's. At most one is open for an
-- owner (`waiting`, or `failed` until someone sees to it); the rest are what
-- became of the earlier ones. `tag` is the draft as it was when the date was
-- set, so a draft anyone changed since never goes live unseen; `confirmed`
-- the accessibility warnings the person was shown and accepted. A row's
-- owner, date and person never change; only its state does, once it is no
-- longer waiting. `reason`: why it couldn't be published, in words.
--
-- Not read by the public host. The trigger is ENABLE ALWAYS (D-067).

CREATE TABLE public.site_publish_dates (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  owner_id uuid NOT NULL,
  publish_at timestamptz NOT NULL,
  tag text NOT NULL CHECK (tag <> '' AND length(tag) <= 200),
  confirmed jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(confirmed) = 'array'),
  set_by uuid NOT NULL REFERENCES public.users (id),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL DEFAULT 'waiting'
    CHECK (state IN ('waiting', 'failed', 'published', 'cancelled')),
  ended_at timestamptz,
  reason text CHECK (reason <> '' AND length(reason) <= 2000),
  PRIMARY KEY (organization_id, site_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  CONSTRAINT site_publish_dates_ended CHECK ((state = 'waiting') = (ended_at IS NULL)),
  CONSTRAINT site_publish_dates_reason CHECK (state IN ('failed', 'cancelled') OR reason IS NULL)
);
CREATE UNIQUE INDEX site_publish_dates_open
  ON public.site_publish_dates (organization_id, site_id, owner_id)
  WHERE state IN ('waiting', 'failed');
CREATE INDEX site_publish_dates_due ON public.site_publish_dates (publish_at)
  WHERE state = 'waiting';

CREATE FUNCTION public.site_publish_dates_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.organization_id, NEW.site_id, NEW.id, NEW.owner_id, NEW.publish_at, NEW.tag,
      NEW.confirmed, NEW.set_by, NEW.set_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.site_id, OLD.id, OLD.owner_id, OLD.publish_at, OLD.tag,
      OLD.confirmed, OLD.set_by, OLD.set_at)
     OR OLD.state IN ('published', 'cancelled')
     OR (OLD.state = 'failed' AND NEW.state <> 'cancelled') THEN
    RAISE EXCEPTION 'A date to publish on never changes: set another in its place.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_publish_dates_kept';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER site_publish_dates_guard BEFORE UPDATE ON public.site_publish_dates
  FOR EACH ROW EXECUTE FUNCTION public.site_publish_dates_guard();
ALTER TABLE public.site_publish_dates ENABLE ALWAYS TRIGGER site_publish_dates_guard;
