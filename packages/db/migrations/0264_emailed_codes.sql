-- Emailed second-step codes (T-104a, D-215; O3). John (2026-12-01): the
-- organization chooses which two-step methods its people use, an emailed
-- code is one of them, and nobody is forced to use an authenticator app.
-- This amends 0014 (D-077), whose factors were TOTP only.
--
-- A factor now has a kind, `totp` (as before: a sealed secret and a hash
-- chain) or `email`: no secret and no chain, the address the codes go to
-- (the account's own, checked at set-up), and codes in a table of their own:
--
--   second_step_email_codes  one row per code sent: for one person, their
--             email factor, one session and one purpose (sign_in from the
--             session waiting for its second step, otherwise from a full
--             session), stored only as SHA-256 of a random salt and the
--             code, good for exactly 10 minutes from the database's clock,
--             used once, a newer code for the same session and purpose
--             superseding the older. At most 5 codes a session and 10 a
--             person in an hour, and 30 seconds between two for one
--             session and purpose, all counted here, whoever inserts.
--
-- A pass by emailed code (method `email`) carries the code, which the
-- trigger checks against the live code's salted hash and marks used, then
-- clears; the person's live factor must be of kind `email`, so **an emailed
-- code is never accepted for someone who set up an authenticator**, and a
-- TOTP pass never for someone on email. A pending email factor is confirmed
-- by a sign_in pass with its first code, from the session that set it up.
--
-- What this can't keep (D-215, the cost of John's choice): the server makes
-- each code and writes its hash, so whoever holds the writer role can pass
-- the second step **for people on email** (never for people with an
-- authenticator, whose chain still needs the sealed secret). The same holds
-- for anyone who can read the person's mailbox.

-- ---------------------------------------------------------------------------
-- Factors: a kind, and the address of an email factor.

ALTER TABLE public.second_factors DROP CONSTRAINT second_factors_kind_check;
ALTER TABLE public.second_factors ADD CONSTRAINT second_factors_kind_check
  CHECK (kind IN ('totp', 'email'));
ALTER TABLE public.second_factors ALTER COLUMN secret_box DROP NOT NULL;
ALTER TABLE public.second_factors ALTER COLUMN ratchet_anchor DROP NOT NULL;
ALTER TABLE public.second_factors ADD COLUMN email text
  CONSTRAINT second_factors_email_shape
    CHECK (email IS NULL OR (length(email) BETWEEN 3 AND 254 AND email = lower(email)
                             AND email ~ '^[!-?A-~]+@[a-z0-9.-]+$'));
-- An authenticator has its sealed secret and chain and no address; an email
-- factor has its address and nothing else: a chain of one link never moved.
ALTER TABLE public.second_factors ADD CONSTRAINT second_factors_kind_shape
  CHECK (CASE kind
    WHEN 'totp' THEN secret_box IS NOT NULL AND ratchet_anchor IS NOT NULL AND email IS NULL
    ELSE secret_box IS NULL AND ratchet_anchor IS NULL AND email IS NOT NULL
      AND chain_length = 1 AND ratchet_generation = 0 AND last_step = -1
  END);

-- The address is part of the factor's identity, as its kind is.
DROP TRIGGER zzzz_second_factors_keep_identity ON public.second_factors;
CREATE TRIGGER zzzz_second_factors_keep_identity BEFORE UPDATE ON public.second_factors
  FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity(
    'id', 'user_id', 'kind', 'email', 'enrol_session_id', 'created_at');
ALTER TABLE public.second_factors ENABLE ALWAYS TRIGGER zzzz_second_factors_keep_identity;

-- ---------------------------------------------------------------------------
-- Emailed codes.

CREATE TABLE public.second_step_email_codes (
  id uuid PRIMARY KEY
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  factor_id uuid NOT NULL,
  -- sign_in: the session waiting for its second step; otherwise the
  -- person's own full session the code is asked for in.
  session_id uuid NOT NULL,
  purpose text NOT NULL
    CHECK (purpose IN ('sign_in', 'reauth', 'recovery_codes', 'admin_reset')),
  -- SHA-256 of salt ‖ the code's 6 digits (UTF-8). The salt is random per
  -- code, so equal codes don't look alike.
  salt bytea NOT NULL CHECK (octet_length(salt) = 16),
  code_hash bytea NOT NULL CHECK (octet_length(code_hash) = 32),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  used_xact xid8,
  superseded_at timestamptz,
  -- The code itself, only in the UPDATE that uses it; checked and cleared.
  presented text CHECK (presented IS NULL),
  FOREIGN KEY (user_id, factor_id) REFERENCES public.second_factors (user_id, id)
    ON DELETE CASCADE,
  CHECK (expires_at = created_at + interval '10 minutes'),
  CHECK ((used_at IS NULL) = (used_xact IS NULL)),
  CHECK (used_at IS NULL OR superseded_at IS NULL)
);

CREATE INDEX second_step_email_codes_session
  ON public.second_step_email_codes (session_id, purpose, created_at);
CREATE INDEX second_step_email_codes_user ON public.second_step_email_codes (user_id, created_at);
CREATE INDEX second_step_email_codes_factor ON public.second_step_email_codes (factor_id);

-- Whether a sign_in code of factor f was used in this transaction, from
-- session s (the set-up's own session): what confirms a pending email factor.
CREATE FUNCTION public.second_step_email_code_here(f uuid, s uuid) RETURNS boolean
LANGUAGE sql VOLATILE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.second_step_email_codes c
    WHERE c.factor_id = f AND c.session_id = s AND c.purpose = 'sign_in'
      AND c.used_xact = pg_current_xact_id() AND c.used_at >= now())
$$;

-- A new code: unused, stamped now for exactly 10 minutes, for that person's
-- live email factor (a pending one only at its own set-up's sign-in), from
-- the right kind of live session of theirs, within the sending limits.
CREATE FUNCTION public.second_step_email_codes_check_new() RETURNS trigger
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
     OR (f.state = 'pending' AND NOT (NEW.purpose = 'sign_in'
                                      AND NEW.session_id = f.enrol_session_id)) THEN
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

CREATE TRIGGER second_step_email_codes_check_new BEFORE INSERT
  ON public.second_step_email_codes
  FOR EACH ROW EXECUTE FUNCTION public.second_step_email_codes_check_new();

-- A new code replaces the session's older live code for the same purpose.
CREATE FUNCTION public.second_step_email_codes_supersede() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE public.second_step_email_codes SET superseded_at = clock_timestamp()
  WHERE session_id = NEW.session_id AND purpose = NEW.purpose AND id <> NEW.id
    AND used_at IS NULL AND superseded_at IS NULL;
  RETURN NULL;
END
$$;

CREATE TRIGGER second_step_email_codes_supersede AFTER INSERT
  ON public.second_step_email_codes
  FOR EACH ROW EXECUTE FUNCTION public.second_step_email_codes_supersede();

-- A code is used once, by presenting it, before it expires, while it is the
-- live one and its factor is in use; or superseded by a newer code for the
-- same session and purpose made in this transaction. Nothing else changes.
CREATE FUNCTION public.second_step_email_codes_check_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.used_at IS DISTINCT FROM OLD.used_at THEN
    IF NOT (OLD.used_at IS NULL AND OLD.superseded_at IS NULL AND NEW.superseded_at IS NULL
            AND NEW.used_at IS NOT NULL
            AND OLD.expires_at > clock_timestamp()
            AND (sha256(OLD.salt || convert_to(NEW.presented, 'UTF8')) = OLD.code_hash) IS TRUE
            AND EXISTS (SELECT 1 FROM public.second_factors f
                        WHERE f.id = OLD.factor_id AND f.kind = 'email'
                          AND f.state <> 'revoked')) THEN
      RAISE EXCEPTION 'An emailed code is used once, by presenting it, before it expires.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_email_codes_use';
    END IF;
    NEW.used_at := clock_timestamp();
    NEW.used_xact := pg_current_xact_id();
  ELSIF NEW.presented IS NOT NULL OR NEW.used_xact IS DISTINCT FROM OLD.used_xact THEN
    RAISE EXCEPTION 'An emailed code is used once, by presenting it, before it expires.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_email_codes_use';
  END IF;
  NEW.presented := NULL;
  IF NEW.superseded_at IS DISTINCT FROM OLD.superseded_at THEN
    IF NOT (OLD.superseded_at IS NULL AND OLD.used_at IS NULL AND NEW.superseded_at IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.second_step_email_codes c
              WHERE c.session_id = OLD.session_id AND c.purpose = OLD.purpose AND c.id <> OLD.id
                AND c.created_at > OLD.created_at
                AND c.created_at >= now() AND c.created_at <= clock_timestamp())) THEN
      RAISE EXCEPTION 'An emailed code is superseded only by a newer one.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_email_codes_use';
    END IF;
    NEW.superseded_at := clock_timestamp();
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER second_step_email_codes_check_change BEFORE UPDATE
  ON public.second_step_email_codes
  FOR EACH ROW EXECUTE FUNCTION public.second_step_email_codes_check_change();

CREATE TRIGGER zzzz_second_step_email_codes_keep_identity BEFORE UPDATE
  ON public.second_step_email_codes
  FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity(
    'id', 'user_id', 'factor_id', 'session_id', 'purpose', 'salt', 'code_hash', 'created_at',
    'expires_at');

-- Codes are never removed except with their person or factor (cascade, the
-- owner): the writer has no DELETE or TRUNCATE grant, and TRUNCATE is
-- refused here too. The limits above count these rows.
CREATE FUNCTION public.second_step_email_codes_keep() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Emailed codes are kept.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_email_codes_kept';
END
$$;

CREATE TRIGGER second_step_email_codes_no_truncate BEFORE TRUNCATE
  ON public.second_step_email_codes
  FOR EACH STATEMENT EXECUTE FUNCTION public.second_step_email_codes_keep();

-- ---------------------------------------------------------------------------
-- Passes by emailed code.

ALTER TABLE public.second_step_passes DROP CONSTRAINT second_step_passes_method_check;
ALTER TABLE public.second_step_passes ADD CONSTRAINT second_step_passes_method_check
  CHECK (method IN ('totp', 'recovery', 'email'));
-- The code, given only in the INSERT; the trigger checks and clears it.
ALTER TABLE public.second_step_passes ADD COLUMN email_code text
  CONSTRAINT second_step_passes_email_code_cleared CHECK (email_code IS NULL);

-- 0014's pass guard, with: a TOTP pass only on an authenticator, an emailed
-- code only on an email factor (so never for someone who set up an
-- authenticator), a pending factor confirmed only by its own kind at its
-- own set-up's sign-in, and the email branch (marked T-104a).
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
  -- with an authenticator. The writer role can pass any emailed code
  -- (D-215), so without this it could pass an email-using system manager's
  -- reset, revoke an authenticator and set the person up again by email.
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
  ELSE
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
  END IF;
  NEW.reveal := NULL;
  NEW.recovery_code := NULL;
  NEW.email_code := NULL;
  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------
-- Factor guards for the new kind.

-- 0014's new-factor guard, with (T-104a): an email factor's address is the
-- account's own at set-up.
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

-- 0117's factor guard, with (T-104a): an email factor's chain never moves,
-- and a pending one is confirmed only by its own first code, used in this
-- transaction from the session that set it up.
CREATE OR REPLACE FUNCTION public.second_factors_check_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  moved boolean := NEW.ratchet_anchor IS DISTINCT FROM OLD.ratchet_anchor
    OR NEW.ratchet_generation IS DISTINCT FROM OLD.ratchet_generation
    OR NEW.last_step IS DISTINCT FROM OLD.last_step;
  now_step bigint := public.totp_step_now();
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
      NEW.confirmed_at := clock_timestamp();
      NEW.confirmed_xact := pg_current_xact_id();
      NEW.confirmed_order := public.second_step_next_order();
    ELSIF OLD.state = 'pending' AND NEW.state = 'active' AND OLD.kind = 'email' AND NOT moved
          AND public.second_step_email_code_here(OLD.id, OLD.enrol_session_id) THEN
      NEW.confirmed_at := clock_timestamp();
      NEW.confirmed_xact := pg_current_xact_id();
      NEW.confirmed_order := public.second_step_next_order();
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

-- Every guard trigger fires in replica mode too (D-067).
ALTER TABLE public.second_step_email_codes
  ENABLE ALWAYS TRIGGER second_step_email_codes_check_new;
ALTER TABLE public.second_step_email_codes
  ENABLE ALWAYS TRIGGER second_step_email_codes_supersede;
ALTER TABLE public.second_step_email_codes
  ENABLE ALWAYS TRIGGER second_step_email_codes_check_change;
ALTER TABLE public.second_step_email_codes
  ENABLE ALWAYS TRIGGER zzzz_second_step_email_codes_keep_identity;
ALTER TABLE public.second_step_email_codes
  ENABLE ALWAYS TRIGGER second_step_email_codes_no_truncate;
