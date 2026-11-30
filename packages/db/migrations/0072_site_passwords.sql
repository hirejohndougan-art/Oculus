-- Site passwords (T-019d1, D-019, D-052 "Site passwords", D-128). Numbered
-- 0072, reserved in docs/SPRINT.md above main's 0058 and the numbers held
-- on other branches.
--
-- site_passwords: one row per site that has ever had a password, in a table
-- of its own (D-117: the site row is copied into the change log, so no hash
-- may sit on it). `password_hash` is a PHC string as a person's (core's
-- passwords.ts), or NULL when the password has been removed. `version`
-- starts at 1 and every change (set, changed or removed) raises it by
-- exactly 1, so every unlock made under an older version stops counting.
-- Rows are never deleted (the writer has INSERT and UPDATE only), so a
-- version is never reused.
--
-- session_site_unlocks: one row per session and site unlocked in it, with
-- the password version it was unlocked under. It goes with its session (ON
-- DELETE CASCADE: sign-out, the cleanup). A row counts only while its
-- version is the site's current one and the site still has a password
-- (site-passwords.ts `siteUnlocked`). A new row is checked here: a live,
-- full session of the same organization, the site's current version, and
-- stamped now. The writer has INSERT and DELETE only.
--
-- site_password_events: the change log of site passwords, append-only as
-- people_events (0020): set, removed, a wrong password and an unlock, each
-- with who, which site and which version. Never a password or a hash.
--
-- sign_in_throttles gains the two site counters (core's site-passwords.ts):
-- `site:<site ID>` and `site-user:<site ID>:<user ID>`.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_passwords (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  password_hash text
    CHECK (password_hash IS NULL OR (password_hash ~ '^\$scrypt\$' AND length(password_hash) <= 400)),
  version integer NOT NULL CHECK (version >= 1),
  set_by uuid NOT NULL REFERENCES public.users (id),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

-- A new row is version 1 with a password; every change raises the version
-- by exactly 1 and is stamped now; the site never changes.
CREATE FUNCTION public.site_passwords_version_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.set_at < now() OR NEW.set_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A site password change is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_passwords_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 OR NEW.password_hash IS NULL THEN
      RAISE EXCEPTION 'A site''s first password is version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_passwords_version';
    END IF;
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id THEN
      RAISE EXCEPTION 'A site password row never moves to another site.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_passwords_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every site password change raises its version by 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_passwords_version';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_passwords_version_step BEFORE INSERT OR UPDATE ON public.site_passwords
  FOR EACH ROW EXECUTE FUNCTION public.site_passwords_version_step();

CREATE TABLE public.session_site_unlocks (
  session_id uuid NOT NULL REFERENCES public.sessions (id) ON DELETE CASCADE,
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  password_version integer NOT NULL CHECK (password_version >= 1),
  unlocked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (session_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.site_passwords (organization_id, site_id)
);

-- Unlocks of a site, for ending them when the password changes.
CREATE INDEX session_site_unlocks_site ON public.session_site_unlocks (organization_id, site_id);

-- A new unlock: of a live full session in the site's organization, under
-- the site's current password, stamped now.
CREATE FUNCTION public.session_site_unlocks_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.unlocked_at < now() OR NEW.unlocked_at > clock_timestamp() THEN
    RAISE EXCEPTION 'An unlock is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'session_site_unlocks_now';
  END IF;
  IF NOT EXISTS (
      SELECT 1 FROM public.sessions s
      WHERE s.id = NEW.session_id AND s.stage = 'full'
        AND s.organization_id = NEW.organization_id
        AND public.session_live(s)
        AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)) THEN
    RAISE EXCEPTION 'Only a live full session in the site''s organization unlocks it.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'session_site_unlocks_session';
  END IF;
  -- Waits for a password change at the same moment, and reads it after.
  IF NOT EXISTS (
      SELECT 1 FROM public.site_passwords p
      WHERE p.organization_id = NEW.organization_id AND p.site_id = NEW.site_id
        AND p.version = NEW.password_version AND p.password_hash IS NOT NULL
      FOR SHARE) THEN
    RAISE EXCEPTION 'An unlock is for the site''s current password.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'session_site_unlocks_version';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER session_site_unlocks_check_new BEFORE INSERT ON public.session_site_unlocks
  FOR EACH ROW EXECUTE FUNCTION public.session_site_unlocks_check_new();

-- Unlock rows never change: a new version needs a new unlock.
CREATE FUNCTION public.session_site_unlocks_fixed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'An unlock never changes; unlock again instead.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'session_site_unlocks_fixed';
END
$$;

CREATE TRIGGER session_site_unlocks_fixed BEFORE UPDATE ON public.session_site_unlocks
  FOR EACH ROW EXECUTE FUNCTION public.session_site_unlocks_fixed();

CREATE TABLE public.site_password_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  site_id uuid NOT NULL,
  kind text NOT NULL CONSTRAINT site_password_events_kind_known
    CHECK (kind IN ('password_set', 'password_removed', 'unlock_failed', 'unlocked')),
  -- The site's password version the event happened under (after it, for a
  -- set or a removal).
  password_version integer NOT NULL CHECK (password_version >= 1),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

-- The audit trail pages newest first, per organization.
CREATE INDEX site_password_events_time
  ON public.site_password_events (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.site_password_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'site_password_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_password_events_check_new
  BEFORE INSERT ON public.site_password_events
  FOR EACH ROW EXECUTE FUNCTION public.site_password_events_check_new();

CREATE FUNCTION public.site_password_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'site_password_events_append_only';
END
$$;

CREATE TRIGGER site_password_events_append_only
  BEFORE UPDATE OR DELETE ON public.site_password_events
  FOR EACH ROW EXECUTE FUNCTION public.site_password_events_append_only();

CREATE TRIGGER site_password_events_no_truncate
  BEFORE TRUNCATE ON public.site_password_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.site_password_events_append_only();

ALTER TABLE public.site_passwords ENABLE ALWAYS TRIGGER site_passwords_version_step;
ALTER TABLE public.session_site_unlocks ENABLE ALWAYS TRIGGER session_site_unlocks_check_new;
ALTER TABLE public.session_site_unlocks ENABLE ALWAYS TRIGGER session_site_unlocks_fixed;
ALTER TABLE public.site_password_events ENABLE ALWAYS TRIGGER site_password_events_check_new;
ALTER TABLE public.site_password_events ENABLE ALWAYS TRIGGER site_password_events_append_only;
ALTER TABLE public.site_password_events ENABLE ALWAYS TRIGGER site_password_events_no_truncate;

-- The two site counters (core's siteThrottleKey and siteThrottleUserKey).
ALTER TABLE public.sign_in_throttles DROP CONSTRAINT sign_in_throttles_key_check;
ALTER TABLE public.sign_in_throttles ADD CONSTRAINT sign_in_throttles_key_check
  CHECK (key ~ '^((reset:)?(account:[0-9a-f]{64}|source:v4:[0-9.]{7,15}|source:v6:[0-9a-f:]{7,39}::/64|source:other)|reset:source:v6:[0-9a-f:]{5,29}::/48|reauth:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|site:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|site-user:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$');
