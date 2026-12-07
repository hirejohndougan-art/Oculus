-- Each site's public path name, kept in Oculus (S-197, D-270, amends
-- D-230). Numbered 0292, reserved in docs/SPRINT.md.
--
-- On shared hosting every public site lives at `<admin origin>/<name>/`.
-- Before this, the names were only in `OCULUS_PATH_SITES` in the server's
-- settings file, so a new site had no public address until someone edited
-- that file over SSH. Now a system manager gives the name in Oculus (when
-- the site is made, or later in Settings › Sites), and the one-request
-- front (cgi.ts, cgi-cron.ts) reads these rows as well as the setting; the
-- setting wins on a clash.
--
-- site_public_paths: one row per name. `current` marks the site's address
-- now (at most one per site); a former name (`current` false) is kept so
-- old links are sent on to the current one (T-088a's idea, at the path's
-- level). A name belongs to one site in the whole install: every site
-- shares the admin's host. The service checks the name with core
-- (`pathSiteNameIssue`: shape, length, reserved names) before writing; the
-- shape and length are held here too.
--
-- site_public_path_events: the change log, append-only as
-- site_public_access_events (0152): who gave which site which name (NULL:
-- took its address away), and when.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_public_paths (
  name text PRIMARY KEY CONSTRAINT site_public_paths_name_shape
    CHECK (name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(name) <= 40),
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  current boolean NOT NULL,
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE UNIQUE INDEX site_public_paths_one_current
  ON public.site_public_paths (organization_id, site_id) WHERE current;

CREATE INDEX site_public_paths_site ON public.site_public_paths (organization_id, site_id);

CREATE TABLE public.site_public_path_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  site_id uuid NOT NULL,
  name text CHECK (name IS NULL OR (name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(name) <= 40)),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_public_path_events_time
  ON public.site_public_path_events (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.site_public_path_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'site_public_path_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_public_path_events_check_new
  BEFORE INSERT ON public.site_public_path_events
  FOR EACH ROW EXECUTE FUNCTION public.site_public_path_events_check_new();

CREATE FUNCTION public.site_public_path_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'site_public_path_events_append_only';
END
$$;

CREATE TRIGGER site_public_path_events_append_only
  BEFORE UPDATE OR DELETE ON public.site_public_path_events
  FOR EACH ROW EXECUTE FUNCTION public.site_public_path_events_append_only();

CREATE TRIGGER site_public_path_events_no_truncate
  BEFORE TRUNCATE ON public.site_public_path_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.site_public_path_events_append_only();

ALTER TABLE public.site_public_path_events ENABLE ALWAYS TRIGGER site_public_path_events_check_new;
ALTER TABLE public.site_public_path_events ENABLE ALWAYS TRIGGER site_public_path_events_append_only;
ALTER TABLE public.site_public_path_events ENABLE ALWAYS TRIGGER site_public_path_events_no_truncate;
