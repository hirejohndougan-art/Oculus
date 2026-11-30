-- Locked and restricted public sites (T-080f2, D-152, on D-128). Numbered
-- 0092, reserved for T-080f in docs/SPRINT.md.
--
-- site_public_access: one row per site whose public access was ever set:
-- `open` (anyone; also what a site with no row is), `password` (visitors
-- enter the site's password, D-128's, the same hash and version) or
-- `restricted` (closed to the public). `password` with no password set is
-- answered as `restricted` by the readers (never open). `version` counts
-- changes (an edit says which version it started from); every change is
-- stamped now. Rows are never deleted.
--
-- site_public_access_events: the change log of the setting, append-only as
-- people_events (0020): who set which access on which site, and when.
--
-- site_visitor_unlocks: a visitor's unlock of a `password` site, kept apart
-- from session_site_unlocks (0072): a visitor has no session, and their
-- unlock gives no staff access. The token is 256 random bits in a
-- host-only cookie, stored only as its SHA-256; the row keeps the site's
-- password version it was made under and ends after 7 days (`expires_at`),
-- when the password changes (the version no longer matches) or when the
-- setting leaves `password` (the service deletes the site's unlocks). The
-- cleanup deletes ended rows; a reader refuses them anyway.
--
-- sign_in_throttles gains the visitors' counters (core's site-passwords.ts):
-- `site-public:<site>` and `visitor:<address key>`, apart from staff's.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_public_access (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  access text NOT NULL CONSTRAINT site_public_access_known
    CHECK (access IN ('open', 'password', 'restricted')),
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.site_public_access_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.changed_at < now() OR NEW.changed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change of public access is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_public_access_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A site''s first public access setting is version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_public_access_version';
    END IF;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id THEN
      RAISE EXCEPTION 'A public access row never moves to another site.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_public_access_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every change of public access is the next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_public_access_version';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_public_access_step BEFORE INSERT OR UPDATE ON public.site_public_access
  FOR EACH ROW EXECUTE FUNCTION public.site_public_access_step();

CREATE TABLE public.site_public_access_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  site_id uuid NOT NULL,
  access text NOT NULL CHECK (access IN ('open', 'password', 'restricted')),
  version integer NOT NULL CHECK (version >= 1),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_public_access_events_time
  ON public.site_public_access_events (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.site_public_access_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'site_public_access_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_public_access_events_check_new
  BEFORE INSERT ON public.site_public_access_events
  FOR EACH ROW EXECUTE FUNCTION public.site_public_access_events_check_new();

CREATE FUNCTION public.site_public_access_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'site_public_access_events_append_only';
END
$$;

CREATE TRIGGER site_public_access_events_append_only
  BEFORE UPDATE OR DELETE ON public.site_public_access_events
  FOR EACH ROW EXECUTE FUNCTION public.site_public_access_events_append_only();

CREATE TRIGGER site_public_access_events_no_truncate
  BEFORE TRUNCATE ON public.site_public_access_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.site_public_access_events_append_only();

CREATE TABLE public.site_visitor_unlocks (
  token_hash bytea PRIMARY KEY CHECK (octet_length(token_hash) = 32),
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  password_version integer NOT NULL CHECK (password_version >= 1),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '7 days'),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.site_passwords (organization_id, site_id)
);

-- Ending a site's unlocks, and the cleanup by time.
CREATE INDEX site_visitor_unlocks_site ON public.site_visitor_unlocks (organization_id, site_id);
CREATE INDEX site_visitor_unlocks_expiry ON public.site_visitor_unlocks (expires_at);

-- A new unlock: for a site whose public access is `password`, under its
-- current password, made now. Rows never change.
CREATE FUNCTION public.site_visitor_unlocks_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.created_at < now() OR NEW.created_at > clock_timestamp() THEN
    RAISE EXCEPTION 'An unlock is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_visitor_unlocks_now';
  END IF;
  IF NOT EXISTS (
      SELECT 1 FROM public.site_public_access a
      WHERE a.organization_id = NEW.organization_id AND a.site_id = NEW.site_id
        AND a.access = 'password'
      FOR SHARE) THEN
    RAISE EXCEPTION 'Only a site whose public access is password unlocks for visitors.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_visitor_unlocks_access';
  END IF;
  IF NOT EXISTS (
      SELECT 1 FROM public.site_passwords p
      WHERE p.organization_id = NEW.organization_id AND p.site_id = NEW.site_id
        AND p.version = NEW.password_version AND p.password_hash IS NOT NULL
      FOR SHARE) THEN
    RAISE EXCEPTION 'An unlock is for the site''s current password.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_visitor_unlocks_version';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_visitor_unlocks_check_new BEFORE INSERT ON public.site_visitor_unlocks
  FOR EACH ROW EXECUTE FUNCTION public.site_visitor_unlocks_check_new();

CREATE FUNCTION public.site_visitor_unlocks_fixed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'A visitor''s unlock never changes; unlock again instead.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_visitor_unlocks_fixed';
END
$$;

CREATE TRIGGER site_visitor_unlocks_fixed BEFORE UPDATE ON public.site_visitor_unlocks
  FOR EACH ROW EXECUTE FUNCTION public.site_visitor_unlocks_fixed();

ALTER TABLE public.site_public_access ENABLE ALWAYS TRIGGER site_public_access_step;
ALTER TABLE public.site_public_access_events ENABLE ALWAYS TRIGGER site_public_access_events_check_new;
ALTER TABLE public.site_public_access_events ENABLE ALWAYS TRIGGER site_public_access_events_append_only;
ALTER TABLE public.site_public_access_events ENABLE ALWAYS TRIGGER site_public_access_events_no_truncate;
ALTER TABLE public.site_visitor_unlocks ENABLE ALWAYS TRIGGER site_visitor_unlocks_check_new;
ALTER TABLE public.site_visitor_unlocks ENABLE ALWAYS TRIGGER site_visitor_unlocks_fixed;

-- The visitors' counters (core's siteThrottlePublicKey and visitorThrottleKey).
ALTER TABLE public.sign_in_throttles DROP CONSTRAINT sign_in_throttles_key_check;
ALTER TABLE public.sign_in_throttles ADD CONSTRAINT sign_in_throttles_key_check
  CHECK (key ~ '^((reset:|visitor:)?(account:[0-9a-f]{64}|source:v4:[0-9.]{7,15}|source:v6:[0-9a-f:]{7,39}::/64|source:other)|reset:source:v6:[0-9a-f:]{5,29}::/48|reauth:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|site(-public)?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|site-user:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$');
