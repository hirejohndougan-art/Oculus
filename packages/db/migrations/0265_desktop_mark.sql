-- The desktop version doesn't require two-step sign-in (T-105a, D-216; O3).
-- John (2026-12-01): "If installed as a desktop app don't require two
-- factor authentication." Amends 0014 and 0264 (D-077, D-215).
--
-- desktop_install  one row, written only by the database owner: made by
--             `npm run desktop:database` (T-057) when it sets up a desktop
--             database, and removed by the owner's command when that
--             database moves to a server. `npm run setup` and a server
--             install never write it, and the writer role can only read it
--             (it has SELECT on every table, nothing else here), so a server
--             install's second step can't be switched off with one UPDATE.
--
-- While the row is there, a pass of method `desktop` (no code, no factor)
-- stands for the second step of a person **who has no two-step set-up in
-- use**: signing in, re-entering the password, and a system manager's reset.
-- Someone who turned a second step on for themselves must use it. Without
-- the row, a `desktop` pass is refused for everyone, whoever writes it.

CREATE TABLE public.desktop_install (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  marked_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Whether this database is a desktop install's.
CREATE FUNCTION public.desktop_install_marked() RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.desktop_install)
$$;

-- A desktop pass has no factor; every other pass has one.
ALTER TABLE public.second_step_passes ALTER COLUMN factor_id DROP NOT NULL;
ALTER TABLE public.second_step_passes DROP CONSTRAINT second_step_passes_method_check;
ALTER TABLE public.second_step_passes ADD CONSTRAINT second_step_passes_method_check
  CHECK (method IN ('totp', 'recovery', 'email', 'desktop'));
ALTER TABLE public.second_step_passes ADD CONSTRAINT second_step_passes_desktop_factor
  CHECK ((method = 'desktop') = (factor_id IS NULL));

-- 0264's pass guard, with the desktop branch (marked T-105a).
CREATE OR REPLACE FUNCTION public.second_step_passes_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  f public.second_factors;
  n integer;
BEGIN
  NEW.created_at := clock_timestamp();
  NEW.created_xact := pg_current_xact_id();
  IF NOT EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = NEW.user_id AND u.disabled_at IS NULL
        AND (NEW.purpose <> 'admin_reset' OR u.system_admin)) THEN
    RAISE EXCEPTION 'That account can''t pass a second step for that.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_user';
  END IF;
  IF NOT EXISTS (
      SELECT 1 FROM public.sessions s
      WHERE s.id = NEW.session_id AND s.user_id = NEW.user_id
        AND s.stage = CASE WHEN NEW.purpose = 'sign_in' THEN 'second_step' ELSE 'full' END
        AND public.session_live(s)
        AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)) THEN
    RAISE EXCEPTION 'A second step passes only in that person''s own live session.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_session';
  END IF;
  IF NEW.method = 'desktop' THEN
    -- T-105a: only on a desktop install (the owner's mark), only for someone
    -- with no two-step set-up in use, and never for new recovery codes
    -- (there are none without a set-up). No user row lock here: re-entry
    -- holds its session row by now, and the order is users, then sessions
    -- (the review's deadlock).
    IF NOT public.desktop_install_marked()
       OR NEW.purpose = 'recovery_codes'
       OR NEW.factor_id IS NOT NULL
       OR EXISTS (SELECT 1 FROM public.second_factors c
                  WHERE c.user_id = NEW.user_id AND c.state = 'active') THEN
      RAISE EXCEPTION 'A second step is skipped only on the desktop version, by someone who hasn''t set one up.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_desktop';
    END IF;
    NEW.reveal := NULL;
    NEW.recovery_code := NULL;
    NEW.email_code := NULL;
    RETURN NEW;
  END IF;
  SELECT * INTO f FROM public.second_factors
  WHERE id = NEW.factor_id AND user_id = NEW.user_id FOR UPDATE;
  IF NOT FOUND OR f.state = 'revoked'
     -- T-104a: each kind takes its own codes; recovery codes work for both.
     OR (NEW.method = 'totp' AND f.kind <> 'totp')
     OR (NEW.method = 'email' AND f.kind <> 'email')
     OR (f.state = 'pending' AND NOT (NEW.purpose = 'sign_in' AND NEW.method = f.kind
                                      AND NEW.session_id = f.enrol_session_id)) THEN
    RAISE EXCEPTION 'That second factor can''t be used for that.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_factor';
  END IF;
  -- T-104a's review: a system manager's emailed code never resets someone
  -- with an authenticator (0264).
  IF NEW.purpose = 'admin_reset' AND NEW.method = 'email' AND EXISTS (
      SELECT 1 FROM public.second_factors t
      WHERE t.user_id = NEW.target_user_id AND t.kind = 'totp' AND t.state <> 'revoked') THEN
    RAISE EXCEPTION 'Resetting someone''s authenticator needs a system manager''s authenticator or recovery code.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_target';
  END IF;
  IF NEW.method = 'totp' THEN
    -- second_factors_check_change checks the link and the step.
    UPDATE public.second_factors
    SET ratchet_anchor = NEW.reveal,
        ratchet_generation = ratchet_generation + 1, last_step = NEW.step, state = 'active'
    WHERE id = f.id;
  ELSIF NEW.method = 'email' THEN
    -- T-104a: the live code for this session and purpose;
    -- second_step_email_codes_check_change checks it against its salted
    -- hash and that it hasn't expired, and marks it used.
    UPDATE public.second_step_email_codes
    SET used_at = clock_timestamp(), presented = NEW.email_code
    WHERE user_id = NEW.user_id AND factor_id = f.id AND session_id = NEW.session_id
      AND purpose = NEW.purpose AND used_at IS NULL AND superseded_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN
      RAISE EXCEPTION 'That emailed code isn''t one this session can use.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_code';
    END IF;
    IF f.state = 'pending' THEN
      -- second_factors_check_change confirms it only with that code used here.
      UPDATE public.second_factors SET state = 'active' WHERE id = f.id;
    END IF;
  ELSIF NEW.method = 'recovery' THEN
    -- second_step_recovery_codes_check_change checks the code against its hash.
    UPDATE public.second_step_recovery_codes
    SET used_at = clock_timestamp(), presented = NEW.recovery_code
    WHERE user_id = NEW.user_id AND factor_id = f.id
      AND code_hash = sha256(convert_to(NEW.recovery_code, 'UTF8'))
      AND used_at IS NULL AND superseded_at IS NULL;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN
      RAISE EXCEPTION 'That recovery code isn''t one this person can use.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_code';
    END IF;
  ELSE
    RAISE EXCEPTION 'That second factor can''t be used for that.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_factor';
  END IF;
  NEW.reveal := NULL;
  NEW.recovery_code := NULL;
  NEW.email_code := NULL;
  RETURN NEW;
END
$$;

-- The mark itself: made and removed only by the owner (no writer grant),
-- logged by the commands that do it, never by a request.
