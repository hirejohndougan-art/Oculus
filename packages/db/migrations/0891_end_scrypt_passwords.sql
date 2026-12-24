-- The end of scrypt password hashes (S-139, D-870; D-202 moved new ones to
-- Argon2id in 0252). To install only after 0890's email went to everyone
-- who still had one.
--
--   password_hash_ok    allows exactly today's Argon2id settings.
--   users.password_hash is NULL for a person who must choose a new password:
--                       everyone whose hash was still scrypt. Their sessions
--                       end, their account, roles and two-step sign-in stay,
--                       and "Forgot your password?" or a system manager's
--                       link sets the new one. Only this file makes it NULL:
--                       from here on users_password_kept refuses to take a
--                       password away or make an account without one.
--   users.password_notice_at  NULL again for those people, so the job that
--                       told them it would happen tells them it has.
--   site_passwords      a scrypt one is replaced by a mark that isn't a hash,
--                       under a new version (so every unlock under it ends).
--                       The site stays locked, never open, and Settings ›
--                       Sites already says such a password must be set again.
--
-- Nobody is locked out for good: with active system managers of whom none
-- has an Argon2id password, this file refuses and changes nothing (one signs
-- in once with the version before, or `npm run db:manager-password` sets
-- one's password), and the guards for the last active system manager (0020,
-- 0339) now count only those who have a password.

-- Taken first, so no sign-in or password change slips in after the check.
ALTER TABLE public.users ALTER COLUMN password_hash DROP NOT NULL;
LOCK TABLE public.site_passwords IN ACCESS EXCLUSIVE MODE;

CREATE OR REPLACE FUNCTION public.password_hash_ok(h text) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT h ~ '^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$'
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.users u WHERE u.system_admin AND u.disabled_at IS NULL)
     AND NOT EXISTS (
       SELECT 1 FROM public.users u
       WHERE u.system_admin AND u.disabled_at IS NULL AND public.password_hash_ok(u.password_hash)
     ) THEN
    RAISE EXCEPTION 'No system manager has signed in since passwords moved to the stronger form, so this update would lock every one of them out. Nothing was changed by it. Have a system manager sign in once with the version before this update, or run npm run db:manager-password, then update again.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'users_system_manager_password';
  END IF;
END
$$;

UPDATE public.users
SET password_hash = NULL, password_notice_at = NULL,
    sessions_valid_after = greatest(sessions_valid_after, clock_timestamp())
WHERE NOT public.password_hash_ok(password_hash);

UPDATE public.site_passwords
SET password_hash = '$argon2id$set-again', version = version + 1, set_at = clock_timestamp()
WHERE password_hash ~ '^\$scrypt\$';

ALTER TABLE public.site_passwords DROP CONSTRAINT site_passwords_password_hash_check;
ALTER TABLE public.site_passwords ADD CONSTRAINT site_passwords_password_hash_check
  CHECK (password_hash IS NULL
         OR (password_hash ~ '^\$argon2id\$' AND length(password_hash) <= 400));

CREATE FUNCTION public.users_password_kept() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.password_hash IS NULL AND (TG_OP = 'INSERT' OR OLD.password_hash IS NOT NULL) THEN
    RAISE EXCEPTION 'A password is replaced, never taken away.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'users_password_kept';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER users_password_kept BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.users_password_kept();

ALTER TABLE public.users ENABLE ALWAYS TRIGGER users_password_kept;

-- 0020's guard, counting only system managers who have a password.
CREATE OR REPLACE FUNCTION public.users_last_system_admin() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.system_admin AND OLD.disabled_at IS NULL AND NEW.disabled_at IS NOT NULL THEN
    PERFORM 1 FROM public.users u
    WHERE u.system_admin AND u.disabled_at IS NULL AND u.id <> OLD.id
    ORDER BY u.id
    FOR NO KEY UPDATE;
    IF NOT EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.system_admin AND u.disabled_at IS NULL AND u.id <> OLD.id
        AND u.password_hash IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'The last active system admin can''t be disabled.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'users_last_system_admin';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- 0339's guard, the same way; everything else in it is unchanged.
CREATE OR REPLACE FUNCTION public.users_system_admin_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.system_admin IS NOT DISTINCT FROM OLD.system_admin THEN
    RETURN NEW;
  END IF;
  IF NOT NEW.system_admin THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.system_manager_removals r
      WHERE r.user_id = NEW.id AND r.confirmed_at = now()
    ) THEN
      RAISE EXCEPTION 'A system manager stays one unless another confirms the change.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'users_system_admin_kept';
    END IF;
    IF OLD.disabled_at IS NULL THEN
      PERFORM 1 FROM public.users u
      WHERE u.system_admin AND u.disabled_at IS NULL AND u.id <> OLD.id
      ORDER BY u.id
      FOR NO KEY UPDATE;
      IF NOT EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.system_admin AND u.disabled_at IS NULL AND u.id <> OLD.id
          AND u.password_hash IS NOT NULL
      ) THEN
        RAISE EXCEPTION 'The last active system manager stays one.'
          USING ERRCODE = 'integrity_constraint_violation',
                CONSTRAINT = 'users_last_system_admin_demoted';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  -- Made in this transaction (granted_at = now(), which the grant's own
  -- check holds to the transaction's start), by a check that has passed.
  IF NOT EXISTS (
    SELECT 1 FROM public.system_manager_grants g
    WHERE g.user_id = NEW.id AND g.granted_at = now()
  ) OR NEW.disabled_at IS NOT NULL THEN
    RAISE EXCEPTION 'A system manager is made only through a recorded grant.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'users_system_admin_made';
  END IF;
  RETURN NEW;
END
$$;
