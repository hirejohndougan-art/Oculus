-- Moving from an emailed code to an authenticator app (T-104d, D-220; O9).
-- Amends 0014, 0117, 0264 and 0265 (D-077, D-215).
--
-- A person whose two-step sign-in is by emailed code may set up an
-- authenticator themselves, and must when the System settings' rule no
-- longer allows emailed codes. The new authenticator is a factor of kind
-- `totp` set up **beside** the email factor still in use:
--
--   second_factors.replaces  the person's email factor in use that this
--             pending authenticator will replace. Set only on a `totp`
--             factor, only at its insert, from that person's own full
--             session in which the password and the second step were
--             entered in the last 10 minutes (signing in, or entering them
--             again). One pending factor and one active factor per person
--             (the two indexes below replace 0014's one live factor).
--
-- It is confirmed by a pass of purpose `move` with a code from the new app
-- (the next link of its hash chain, as every TOTP pass), from the session
-- that set it up. Its confirmation **revokes the email factor in the same
-- UPDATE**: the factor guard does it, after it has checked the link and
-- the step, and the email factor's own guard takes that revocation only
-- from there (nested in that UPDATE, with the same link, which must hash to
-- the pending authenticator's anchor). So the writer role can neither
-- revoke someone's email factor without the new authenticator's next link,
-- nor confirm an authenticator without it, nor leave two factors in use.
-- New recovery codes are made in that transaction (0014's guard: a factor
-- confirmed here), which supersedes the old ones. Every other session of
-- the person ends; the one that confirmed stays signed in.
--
-- There is no way back: an email factor is never set up beside an
-- authenticator (only a system manager's reset, then a new set-up).

-- ---------------------------------------------------------------------------
-- Factors: what a pending authenticator replaces, and the link that
-- revokes it (given only in that UPDATE; checked and cleared).

ALTER TABLE public.second_factors ADD COLUMN replaces uuid;
ALTER TABLE public.second_factors ADD COLUMN presented_link bytea
  CONSTRAINT second_factors_presented_link_cleared CHECK (presented_link IS NULL);
ALTER TABLE public.second_factors ADD CONSTRAINT second_factors_replaces_kind
  CHECK (replaces IS NULL OR (kind = 'totp' AND replaces <> id));
ALTER TABLE public.second_factors ADD CONSTRAINT second_factors_replaces_same_person
  FOREIGN KEY (user_id, replaces) REFERENCES public.second_factors (user_id, id)
  ON DELETE CASCADE;
CREATE INDEX second_factors_replaces ON public.second_factors (replaces)
  WHERE replaces IS NOT NULL;

-- One factor in use per person, as before, and at most one being set up;
-- a set-up beside a factor in use only as a move (the insert guard below).
DROP INDEX public.second_factors_one_live;
CREATE UNIQUE INDEX second_factors_one_active ON public.second_factors (user_id)
  WHERE state = 'active';
CREATE UNIQUE INDEX second_factors_one_pending ON public.second_factors (user_id)
  WHERE state = 'pending';

-- `replaces` is part of the factor's identity, as its kind and address are.
DROP TRIGGER zzzz_second_factors_keep_identity ON public.second_factors;
CREATE TRIGGER zzzz_second_factors_keep_identity BEFORE UPDATE ON public.second_factors
  FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity(
    'id', 'user_id', 'kind', 'email', 'enrol_session_id', 'created_at', 'replaces');
ALTER TABLE public.second_factors ENABLE ALWAYS TRIGGER zzzz_second_factors_keep_identity;

-- 0264's new-factor guard, with (T-104d): a set-up from a waiting session
-- only for someone with no factor in use (the index no longer says so),
-- and a move: an authenticator beside the person's email factor in use,
-- from their own full session with a recent password and second step.
CREATE OR REPLACE FUNCTION public.second_factors_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT (NEW.state = 'pending' AND NEW.ratchet_generation = 0 AND NEW.last_step = -1
          AND NEW.confirmed_at IS NULL AND NEW.confirmed_xact IS NULL
          AND NEW.confirmed_order IS NULL
          AND NEW.revoked_at IS NULL AND NEW.revoked_by_pass IS NULL
          AND NEW.presented_link IS NULL) THEN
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
  IF NOT EXISTS (
      SELECT 1 FROM public.sessions s
      WHERE s.id = NEW.enrol_session_id AND s.user_id = NEW.user_id
        AND s.stage = 'second_step' AND public.session_live(s)
        AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)) THEN
    RAISE EXCEPTION 'A second factor is set up from that person''s session waiting for its second step.'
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

-- 0264's factor guard, with (T-104d, marked): confirming a move's
-- authenticator first revokes the email factor it replaces, in a nested
-- UPDATE carrying the link just checked; the email factor's revocation is
-- taken only that way (besides a reset and the key loss, as before).
CREATE OR REPLACE FUNCTION public.second_factors_check_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  moved boolean := NEW.ratchet_anchor IS DISTINCT FROM OLD.ratchet_anchor
    OR NEW.ratchet_generation IS DISTINCT FROM OLD.ratchet_generation
    OR NEW.last_step IS DISTINCT FROM OLD.last_step;
  now_step bigint := public.totp_step_now();
  n integer;
BEGIN
  IF OLD.state = 'revoked' THEN
    RAISE EXCEPTION 'A revoked second factor never changes.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_revoked';
  END IF;
  IF NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at
     OR NEW.confirmed_xact IS DISTINCT FROM OLD.confirmed_xact
     OR NEW.confirmed_order IS DISTINCT FROM OLD.confirmed_order
     OR NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'A second factor''s confirmation and revocation are stamped by the database.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_stamps';
  END IF;
  IF moved THEN
    IF OLD.kind <> 'totp'
       OR NOT (sha256(NEW.ratchet_anchor) = OLD.ratchet_anchor) IS TRUE
       OR NEW.ratchet_generation IS DISTINCT FROM OLD.ratchet_generation + 1
       OR NEW.chain_length IS DISTINCT FROM OLD.chain_length
       OR NEW.state = 'revoked' THEN
      RAISE EXCEPTION 'The second step''s ratchet moves only with its next link.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_ratchet';
    END IF;
    IF NOT (NEW.last_step > OLD.last_step
            AND NEW.last_step BETWEEN now_step - 2 AND now_step + 2) THEN
      RAISE EXCEPTION 'That code was used already, or is not for now.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_step';
    END IF;
  ELSIF NEW.chain_length IS DISTINCT FROM OLD.chain_length THEN
    RAISE EXCEPTION 'The second step''s ratchet moves only with its next link.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_ratchet';
  END IF;
  IF NEW.state IS DISTINCT FROM OLD.state THEN
    IF OLD.state = 'pending' AND NEW.state = 'active' AND OLD.kind = 'totp' AND moved THEN
      IF OLD.replaces IS NOT NULL THEN
        -- T-104d: the email factor this replaces is revoked first, with the
        -- link just checked (its own guard checks it again), so the one
        -- factor in use moves from the one to the other in this UPDATE.
        UPDATE public.second_factors
        SET state = 'revoked', presented_link = NEW.ratchet_anchor
        WHERE id = OLD.replaces AND user_id = OLD.user_id AND kind = 'email' AND state = 'active';
        GET DIAGNOSTICS n = ROW_COUNT;
        IF n <> 1 THEN
          RAISE EXCEPTION 'The emailed-code set-up this replaces is no longer in use.'
            USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_move';
        END IF;
      END IF;
      NEW.confirmed_at := clock_timestamp();
      NEW.confirmed_xact := pg_current_xact_id();
      NEW.confirmed_order := public.second_step_next_order();
    ELSIF OLD.state = 'pending' AND NEW.state = 'active' AND OLD.kind = 'email' AND NOT moved
          AND public.second_step_email_code_here(OLD.id, OLD.enrol_session_id) THEN
      NEW.confirmed_at := clock_timestamp();
      NEW.confirmed_xact := pg_current_xact_id();
      NEW.confirmed_order := public.second_step_next_order();
    ELSIF OLD.state = 'active' AND NEW.state = 'revoked' AND OLD.kind = 'email'
          AND NEW.revoked_by_pass IS NULL AND NOT moved
          AND pg_trigger_depth() > 1
          AND EXISTS (
            SELECT 1 FROM public.second_factors g
            WHERE g.replaces = OLD.id AND g.user_id = OLD.user_id
              AND g.kind = 'totp' AND g.state = 'pending'
              AND (sha256(NEW.presented_link) = g.ratchet_anchor) IS TRUE) THEN
      -- T-104d: revoked by its replacement's confirmation (above), never
      -- on its own: only from inside that UPDATE, with the new
      -- authenticator's next link.
      NEW.revoked_at := clock_timestamp();
      NEW.presented_link := NULL;
    ELSIF OLD.state = 'pending' AND NEW.state = 'revoked' AND NEW.revoked_by_pass IS NULL
          AND NOT moved
          AND (NOT public.second_step_token_required(OLD.user_id)
               OR public.second_step_token_here(OLD.user_id)
               OR EXISTS (
                 SELECT 1 FROM public.second_step_passes p
                 WHERE p.purpose = 'admin_reset' AND p.target_user_id = OLD.user_id
                   AND public.second_step_pass_here(p))) THEN
      -- A set-up replaced: freely before any reset; after one only by a
      -- start presenting the token, or by another reset.
      NEW.revoked_at := clock_timestamp();
    ELSIF OLD.state = 'active' AND NEW.state = 'revoked' AND NOT moved AND EXISTS (
        SELECT 1 FROM public.second_step_passes p JOIN public.users a ON a.id = p.user_id
        WHERE p.id = NEW.revoked_by_pass AND p.purpose = 'admin_reset'
          AND p.target_user_id = OLD.user_id AND public.second_step_pass_here(p)
          AND a.system_admin AND a.disabled_at IS NULL) THEN
      NEW.revoked_at := clock_timestamp();
    ELSIF NEW.state = 'revoked' AND NEW.revoked_by_pass IS NULL AND NOT moved
          AND public.second_factor_key_loss_here() THEN
      -- The secret key is lost (S-034g): the owner's key-loss row, made in
      -- this transaction, lets every set-up be revoked.
      NEW.revoked_at := clock_timestamp();
    ELSE
      RAISE EXCEPTION 'A second factor is confirmed with a code, and reset only by a system admin''s second step.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_state';
    END IF;
  ELSIF NEW.revoked_by_pass IS DISTINCT FROM OLD.revoked_by_pass THEN
    RAISE EXCEPTION 'A second factor is confirmed with a code, and reset only by a system admin''s second step.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_state';
  END IF;
  RETURN NEW;
END
$$;

-- 0014's "a reset factor ends every session of its person", with (T-104d):
-- an email factor revoked by its replacement's confirmation ends every
-- other session of the person (they were signed in by email, as was any
-- sign-in waiting for its code), but not the one that confirmed it.
CREATE OR REPLACE FUNCTION public.second_factors_reset_ends_sessions() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  keep uuid;
BEGIN
  IF NEW.kind = 'email' AND NEW.revoked_by_pass IS NULL THEN
    SELECT g.enrol_session_id INTO keep FROM public.second_factors g
    WHERE g.replaces = NEW.id AND g.user_id = NEW.user_id
      AND g.kind = 'totp' AND g.state = 'pending';
    IF FOUND THEN
      DELETE FROM public.sessions WHERE user_id = NEW.user_id AND id <> keep;
      RETURN NULL;
    END IF;
  END IF;
  UPDATE public.users SET sessions_valid_after = greatest(sessions_valid_after, clock_timestamp())
  WHERE id = NEW.user_id;
  DELETE FROM public.sessions WHERE user_id = NEW.user_id;
  RETURN NULL;
END
$$;

-- ---------------------------------------------------------------------------
-- Passes: a `move` pass confirms a move's authenticator.

ALTER TABLE public.second_step_passes DROP CONSTRAINT second_step_passes_purpose_check;
ALTER TABLE public.second_step_passes ADD CONSTRAINT second_step_passes_purpose_check
  CHECK (purpose IN ('sign_in', 'reauth', 'recovery_codes', 'admin_reset', 'move'));

-- 0265's pass guard, with (T-104d, marked): a pending factor is confirmed
-- by its own kind at its own set-up's sign-in, or, for a move's
-- authenticator, by a `move` pass with a code from it, from the full
-- session that set it up; a `move` pass is for nothing else.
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
     -- T-104d: a move pass confirms a move's authenticator and nothing else.
     OR (NEW.purpose = 'move' AND NOT (f.state = 'pending' AND f.replaces IS NOT NULL)) THEN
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
  IF NEW.method = 'totp' THEN
    -- second_factors_check_change checks the link and the step (and, for a
    -- move, revokes the email factor it replaces).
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
