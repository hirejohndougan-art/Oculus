-- Setting up two-step sign-in from a signed-in account (S-318, D-380;
-- filed by S1 from S-309, D-342). With Password only ticked the password
-- step completes the sign-in, so nobody is offered a set-up on the way in.
-- Now a person with no set-up in use may start one from their own full
-- session with the password entered in the last 10 minutes (signing in, or
-- re-entering it), as a move to an authenticator already may (0268): a new
-- pass and emailed-code purpose `enrol`, which only confirms a set-up
-- started in that same session, by its own code (never a recovery code,
-- never the password alone or the desktop mark). Everything else about a
-- set-up stands: one in use at a time, the enrolment link after a reset,
-- the kinds and the account's own address, recovery codes only for a
-- factor confirmed in the same transaction.

ALTER TABLE public.second_step_passes DROP CONSTRAINT second_step_passes_purpose_check;
ALTER TABLE public.second_step_passes ADD CONSTRAINT second_step_passes_purpose_check
  CHECK (purpose IN ('sign_in', 'reauth', 'recovery_codes', 'admin_reset', 'move',
                     'system_manager', 'enrol'));
ALTER TABLE public.second_step_email_codes DROP CONSTRAINT second_step_email_codes_purpose_check;
ALTER TABLE public.second_step_email_codes ADD CONSTRAINT second_step_email_codes_purpose_check
  CHECK (purpose IN ('sign_in', 'reauth', 'recovery_codes', 'admin_reset', 'move', 'enrol'));

-- 0268's new-factor guard, with S-318's full session.
CREATE OR REPLACE FUNCTION public.second_factors_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT (NEW.state = 'pending' AND NEW.ratchet_generation = 0 AND NEW.last_step = -1
          AND NEW.confirmed_at IS NULL AND NEW.confirmed_xact IS NULL
          AND NEW.confirmed_order IS NULL
          AND NEW.revoked_at IS NULL AND NEW.revoked_by_pass IS NULL) THEN
    RAISE EXCEPTION 'A new second factor starts pending, with its ratchet at the start.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_new';
  END IF;
  NEW.created_at := clock_timestamp();
  PERFORM 1 FROM public.users WHERE id = NEW.user_id FOR SHARE;
  IF NEW.replaces IS NOT NULL THEN
    -- T-104d: a move to an authenticator, from email only.
    IF NOT (NEW.kind = 'totp' AND EXISTS (
        SELECT 1 FROM public.second_factors r
        WHERE r.id = NEW.replaces AND r.user_id = NEW.user_id
          AND r.kind = 'email' AND r.state = 'active')) THEN
      RAISE EXCEPTION 'Only an emailed-code set-up in use is moved, and only to an authenticator.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_move';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.sessions s
        WHERE s.id = NEW.enrol_session_id AND s.user_id = NEW.user_id
          AND s.stage = 'full' AND public.session_live(s)
          AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)
          AND s.password_at > clock_timestamp() - interval '10 minutes') THEN
      RAISE EXCEPTION 'A move to an authenticator starts in that person''s own session, with the password and a code entered in the last 10 minutes.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_move_session';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.kind = 'email' AND NOT EXISTS (
      SELECT 1 FROM public.users u WHERE u.id = NEW.user_id AND u.email = NEW.email) THEN
    RAISE EXCEPTION 'Codes are emailed only to the account''s own address.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_new_email';
  END IF;
  -- S-318: or from their own full session with the password entered in the
  -- last 10 minutes (as a move's), for someone with no set-up in use (below).
  IF NOT EXISTS (
      SELECT 1 FROM public.sessions s
      WHERE s.id = NEW.enrol_session_id AND s.user_id = NEW.user_id
        AND public.session_live(s)
        AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)
        AND (s.stage = 'second_step'
             OR (s.stage = 'full' AND s.password_at > clock_timestamp() - interval '10 minutes'))) THEN
    RAISE EXCEPTION 'A second factor is set up from that person''s session waiting for its second step, or their own session with the password entered in the last 10 minutes.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_new_session';
  END IF;
  -- T-104d: 0014's one-live-factor index said this; it now allows a move's
  -- set-up beside a factor in use, so a plain set-up checks it here.
  IF EXISTS (SELECT 1 FROM public.second_factors c
             WHERE c.user_id = NEW.user_id AND c.state = 'active') THEN
    -- As the index refused it before (unique_violation), so callers see the same.
    RAISE EXCEPTION 'Two-step sign-in is already set up for that person.'
      USING ERRCODE = 'unique_violation', CONSTRAINT = 'second_factors_one_active';
  END IF;
  -- After a system admin's reset, every start presents the token in its
  -- own transaction (no exception for earlier starts: second review).
  IF public.second_step_token_required(NEW.user_id)
     AND NOT public.second_step_token_here(NEW.user_id) THEN
    RAISE EXCEPTION 'After a reset, setting up again needs the enrolment link sent to the person.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_new_token';
  END IF;
  RETURN NEW;
END
$$;

-- 0264's emailed-code guard, with S-318's `enrol` codes.
CREATE OR REPLACE FUNCTION public.second_step_email_codes_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  f public.second_factors;
BEGIN
  IF NOT (NEW.used_at IS NULL AND NEW.used_xact IS NULL AND NEW.superseded_at IS NULL
          AND NEW.presented IS NULL) THEN
    RAISE EXCEPTION 'A new emailed code is unused.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_email_codes_new';
  END IF;
  NEW.created_at := clock_timestamp();
  NEW.expires_at := NEW.created_at + interval '10 minutes';
  -- One send at a time per person, so the limits below count every code
  -- (the user row first, as every other path locks).
  PERFORM 1 FROM public.users WHERE id = NEW.user_id AND disabled_at IS NULL FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That account can''t be sent a code.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_email_codes_new';
  END IF;
  -- A reset's code only for a system manager (T-104a's review).
  IF NEW.purpose = 'admin_reset' AND NOT EXISTS (
      SELECT 1 FROM public.users a WHERE a.id = NEW.user_id AND a.system_admin) THEN
    RAISE EXCEPTION 'Only a system manager is sent a code for a reset.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_email_codes_factor';
  END IF;
  SELECT * INTO f FROM public.second_factors WHERE id = NEW.factor_id AND user_id = NEW.user_id;
  IF NOT FOUND OR f.kind <> 'email' OR f.state = 'revoked'
     OR (f.state = 'pending' AND NOT (NEW.purpose IN ('sign_in', 'enrol')
                                      AND NEW.session_id = f.enrol_session_id))
     -- S-318: an `enrol` code only for a set-up being made.
     OR (NEW.purpose = 'enrol' AND f.state <> 'pending') THEN
    RAISE EXCEPTION 'Codes are emailed only to people whose two-step sign-in is by email.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_email_codes_factor';
  END IF;
  IF NOT EXISTS (
      SELECT 1 FROM public.sessions s
      WHERE s.id = NEW.session_id AND s.user_id = NEW.user_id
        AND s.stage = CASE WHEN NEW.purpose = 'sign_in' THEN 'second_step' ELSE 'full' END
        AND public.session_live(s)
        AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)) THEN
    RAISE EXCEPTION 'A code is sent only for that person''s own live session.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_email_codes_session';
  END IF;
  IF EXISTS (
      SELECT 1 FROM public.second_step_email_codes c
      WHERE c.session_id = NEW.session_id AND c.purpose = NEW.purpose
        AND c.created_at > NEW.created_at - interval '30 seconds') THEN
    RAISE EXCEPTION 'A new code waits 30 seconds after the last one for the same thing.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_email_codes_too_soon';
  END IF;
  IF (SELECT count(*) FROM public.second_step_email_codes c
      WHERE c.session_id = NEW.session_id
        AND c.created_at > NEW.created_at - interval '1 hour') >= 5
     OR (SELECT count(*) FROM public.second_step_email_codes c
         WHERE c.user_id = NEW.user_id
           AND c.created_at > NEW.created_at - interval '1 hour') >= 10 THEN
    RAISE EXCEPTION 'Too many codes sent; wait a while.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_email_codes_limit';
  END IF;
  RETURN NEW;
END
$$;

-- 0264's: an `enrol` code confirms a set-up from a full session too.
CREATE OR REPLACE FUNCTION public.second_step_email_code_here(f uuid, s uuid) RETURNS boolean
LANGUAGE sql VOLATILE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.second_step_email_codes c
    WHERE c.factor_id = f AND c.session_id = s AND c.purpose IN ('sign_in', 'enrol')
      AND c.used_xact = pg_current_xact_id() AND c.used_at >= now())
$$;

-- 0403's pass guard, with S-318's `enrol` passes (marked).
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
    -- S-366: or for someone whose own set-up's method the rule no longer
    -- allows (John: "Choosing password alone should let me in when I
    -- change to that option in settings"); their set-up is kept.
    IF NOT public.sign_in_password_only_for(NEW.user_id)
       OR NEW.purpose NOT IN ('sign_in', 'reauth', 'admin_reset')
       OR NEW.factor_id IS NOT NULL THEN
      RAISE EXCEPTION 'The password alone signs in only while the sign-in rules allow it, for someone with no second step set up or whose method they no longer allow.'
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
       OR NEW.purpose IN ('recovery_codes', 'move', 'enrol')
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
     -- S-318: an `enrol` pass only confirms a set-up started in that session.
     OR (NEW.purpose = 'enrol' AND f.state <> 'pending')
     OR (f.state = 'pending'
         AND NOT (NEW.purpose = 'sign_in' AND NEW.method = f.kind AND f.replaces IS NULL
                  AND NEW.session_id = f.enrol_session_id)
         -- S-318: a set-up from the person's own full session, by its own code.
         AND NOT (NEW.purpose = 'enrol' AND NEW.method = f.kind AND f.replaces IS NULL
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
