-- Sign-in rules: password only, an emailed code, or an authenticator app,
-- as the system manager chooses (S-309, D-342; S1). John (2026-12-07):
-- "dont require a code just the password should be an option in sign in
-- rules" and "let the site manager also give additional ways to
-- authenticate. for instance let them enable email or authenticator app
-- code". Amends 0014, 0264, 0265 and 0268 (D-052, D-215).
--
-- The System settings' `secondStepMethods` may now be a list of the
-- methods allowed (core's validateSystemSettings): `password`, `email`,
-- `authenticator`. While the list holds `password`, a pass of method
-- `password` (no code, no factor) stands for the second step of a person
-- **who has no two-step set-up in use**: signing in, re-entering the
-- password, and a system manager's reset of someone with neither an
-- authenticator nor system-manager rights. Someone who set up a second step
-- must use it. The rule is read here, inside the transaction that writes
-- the pass (and so promotes the session, 0014), under a share lock: once a
-- change that drops `password` commits, every later password-only pass is
-- refused, whoever writes it. Every change of the rule is in the change
-- log (0058's definition_events, D-117), as every System settings change.
--
-- What this can't keep (D-342): System settings are the writer role's to
-- change (D-072), so whoever holds the writer's password can allow the
-- password alone and then sign in as anyone with no set-up, if they also
-- know that person's password. That is the cost of John's choice, and the
-- admin screen says plainly that with password only, anyone who learns a
-- staff password gets in. People with a set-up are not affected.

-- Whether the stored sign-in rule allows the password alone. The older
-- words (`authenticator`, `email`, `either`), no row and anything that
-- isn't a list never do. Locks the row FOR SHARE (VOLATILE for that).
CREATE FUNCTION public.sign_in_password_only_allowed() RETURNS boolean
LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  rule jsonb;
BEGIN
  SELECT s.settings -> 'secondStepMethods' INTO rule
  FROM public.system_settings s
  FOR SHARE;
  RETURN rule IS NOT NULL AND jsonb_typeof(rule) = 'array'
         AND rule @> '["password"]'::jsonb;
END
$$;

-- A password pass has no factor, like a desktop one; every other has one.
ALTER TABLE public.second_step_passes DROP CONSTRAINT second_step_passes_method_check;
ALTER TABLE public.second_step_passes ADD CONSTRAINT second_step_passes_method_check
  CHECK (method IN ('totp', 'recovery', 'email', 'desktop', 'password'));
ALTER TABLE public.second_step_passes DROP CONSTRAINT second_step_passes_desktop_factor;
ALTER TABLE public.second_step_passes ADD CONSTRAINT second_step_passes_desktop_factor
  CHECK ((method IN ('desktop', 'password')) = (factor_id IS NULL));

-- 0268's pass guard, with the password branch (marked S-309).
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
  IF NEW.method = 'password' THEN
    -- S-309 (D-342): the password alone, only while the stored sign-in rule
    -- allows it (read under a share lock in this transaction, so a change
    -- of the rule waits for this one, and this one for a change in flight),
    -- only for someone with no two-step set-up in use, and only to sign in,
    -- re-enter the password or reset someone: never for new recovery codes
    -- (there are none without a set-up), a move, or making a system
    -- manager. No user row lock here, as the desktop's (below).
    IF NOT public.sign_in_password_only_allowed()
       OR NEW.purpose NOT IN ('sign_in', 'reauth', 'admin_reset')
       OR NEW.factor_id IS NOT NULL
       OR EXISTS (SELECT 1 FROM public.second_factors c
                  WHERE c.user_id = NEW.user_id AND c.state = 'active') THEN
      RAISE EXCEPTION 'The password alone signs in only while the sign-in rules allow it, for someone with no second step set up.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_password';
    END IF;
    -- Weaker than an emailed code, so as D-215's: the password alone never
    -- resets someone's authenticator (a move's, not yet confirmed, isn't one
    -- in use), nor a system manager's two-step sign-in.
    IF NEW.purpose = 'admin_reset' AND (
        EXISTS (SELECT 1 FROM public.users v
                WHERE v.id = NEW.target_user_id AND v.system_admin)
        OR EXISTS (SELECT 1 FROM public.second_factors t
                   WHERE t.user_id = NEW.target_user_id AND t.kind = 'totp'
                     AND t.state <> 'revoked'
                     AND NOT (t.state = 'pending' AND t.replaces IS NOT NULL))) THEN
      RAISE EXCEPTION 'Resetting someone''s authenticator, or a system manager''s two-step sign-in, needs a second step of your own.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_target';
    END IF;
    NEW.reveal := NULL;
    NEW.recovery_code := NULL;
    NEW.email_code := NULL;
    RETURN NEW;
  END IF;
  IF NEW.method = 'desktop' THEN
    -- T-105a: only on a desktop install (the owner's mark), only for someone
    -- with no two-step set-up in use, and never for new recovery codes
    -- (there are none without a set-up) or a move (T-104d). No user row
    -- lock here: re-entry holds its session row by now, and the order is
    -- users, then sessions (the review's deadlock).
    IF NOT public.desktop_install_marked()
       OR NEW.purpose IN ('recovery_codes', 'move')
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
     OR (f.state = 'pending'
         AND NOT (NEW.purpose = 'sign_in' AND NEW.method = f.kind AND f.replaces IS NULL
                  AND NEW.session_id = f.enrol_session_id)
         -- T-104d: a move's authenticator, by a code from it, from its session.
         AND NOT (NEW.purpose = 'move' AND NEW.method = 'totp' AND f.replaces IS NOT NULL
                  AND NEW.session_id = f.enrol_session_id))
     -- T-104d: a move pass is the app's code on a move's authenticator, or
     -- the emailed (or recovery) code on the email factor it replaces, from
     -- the session that started it; nothing else.
     OR (NEW.purpose = 'move' AND NOT (
           (f.state = 'pending' AND f.replaces IS NOT NULL AND NEW.method = 'totp')
           OR (f.state = 'active' AND f.kind = 'email' AND NEW.method IN ('email', 'recovery')
               AND EXISTS (SELECT 1 FROM public.second_factors g
                           WHERE g.replaces = f.id AND g.user_id = f.user_id
                             AND g.state = 'pending' AND g.enrol_session_id = NEW.session_id)))) THEN
    RAISE EXCEPTION 'That second factor can''t be used for that.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_factor';
  END IF;
  -- T-104a's review: a system manager's emailed code never resets someone
  -- with an authenticator (0264). A move's authenticator not yet confirmed
  -- isn't one in use (T-104d): the person is still on email.
  IF NEW.purpose = 'admin_reset' AND NEW.method = 'email' AND EXISTS (
      SELECT 1 FROM public.second_factors t
      WHERE t.user_id = NEW.target_user_id AND t.kind = 'totp' AND t.state <> 'revoked'
        AND NOT (t.state = 'pending' AND t.replaces IS NOT NULL)) THEN
    RAISE EXCEPTION 'Resetting someone''s authenticator needs a system manager''s authenticator or recovery code.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_target';
  END IF;
  IF NEW.method = 'totp' AND f.replaces IS NOT NULL THEN
    -- T-104d: the emailed (or recovery) code first, then the swap: the
    -- authenticator into use (its guard checks the link, the step and that
    -- code's pass again) and the email factor revoked (its guard takes that
    -- only once this authenticator is confirmed here), with the one-factor
    -- constraint deferred between the two and checked again at once.
    IF NOT public.second_step_move_code_here(NEW.user_id, f.replaces, NEW.session_id) THEN
      RAISE EXCEPTION 'Moving to an authenticator needs the emailed code too.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_move_code';
    END IF;
    SET CONSTRAINTS public.second_factors_one_active DEFERRED;
    UPDATE public.second_factors
    SET ratchet_anchor = NEW.reveal,
        ratchet_generation = ratchet_generation + 1, last_step = NEW.step, state = 'active'
    WHERE id = f.id;
    UPDATE public.second_factors SET state = 'revoked'
    WHERE id = f.replaces AND user_id = f.user_id AND kind = 'email' AND state = 'active';
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n <> 1 THEN
      RAISE EXCEPTION 'The emailed-code set-up this replaces is no longer in use.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_move';
    END IF;
    SET CONSTRAINTS public.second_factors_one_active IMMEDIATE;
  ELSIF NEW.method = 'totp' THEN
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
