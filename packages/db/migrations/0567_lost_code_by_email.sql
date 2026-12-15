-- "Lost your code?": starting over by email link (S-422, D-414; John,
-- 2026-12-09: "we need a way to start with a fresh authentication code
-- when you lose it", choosing only the reset by email link after being
-- told plainly that anyone who can read the person's email could then get
-- in). Amends 0014, 0264, 0363 and 0422 (D-052, D-077, D-215, D-342).
--
-- After the right password, the code screen offers a link that emails a
-- single-use reset link to the account's own address. Its token is 32
-- random bytes, stored here only as SHA-256, good for 30 minutes, tied to
-- that waiting sign-in (the session that asked for it), one live link per
-- person (a new one supersedes the old) and throttled per person and per
-- sign-in. Opened in that same browser, with the sign-in still waiting for
-- its second step, the link is used once: in that one transaction the
-- person's set-up (and so their recovery codes, which work only while it
-- is in use) is revoked, and an enrolment token (D-077) is made from the
-- link with the same hash, so every start of the new set-up must present
-- the link's token again, as after a system manager's reset: the password
-- alone (which the writer role could set) still sets nothing up.
--
-- A Sign-in rules setting, `lostCodeByEmail` in the System settings, turns
-- it off; it is on when left out (John's default), and anything but `true`
-- or absent counts as off. It is read here under a share lock, in the
-- transaction that makes or uses a link, so once turning it off commits no
-- link is made or used, whoever writes.
--
-- What this can't keep (D-414): the server makes and emails the token, so
-- whoever holds the writer role (who can already set a password, D-068)
-- can now reset anyone's two-step sign-in and set up a new one while this
-- setting is on, for people with an authenticator too. That is the cost of
-- John's choice, said on the setting and in the admin guide; turning the
-- setting off closes it.

-- Whether the stored sign-in rules allow resetting a lost code by email:
-- on unless `lostCodeByEmail` says otherwise. Locks the row FOR SHARE.
CREATE FUNCTION public.sign_in_lost_code_by_email_allowed() RETURNS boolean
LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v jsonb;
BEGIN
  SELECT s.settings -> 'lostCodeByEmail' INTO v
  FROM public.system_settings s
  FOR SHARE;
  RETURN v IS NULL OR v = 'true'::jsonb;
END
$$;

-- Whether person u used a password reset link they asked for themselves in
-- the last 7 days (independent review, high): a self-asked password reset
-- needs only the mailbox (0015), so a reset link straight after it would
-- let the mailbox alone replace someone's two-step sign-in, which 0015's
-- `password_reset_has_factor` exists to prevent (D-078, review L7). A
-- system manager's reset link doesn't count (they decided).
CREATE FUNCTION public.second_step_lost_code_after_reset(u uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.password_resets r
    WHERE r.user_id = u AND r.requested_by IS NULL AND r.used_at IS NOT NULL
      AND r.used_at > clock_timestamp() - interval '7 days')
$$;

CREATE TABLE public.second_step_lost_code_links (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  -- The sign-in waiting for its second step that asked for it; it is used
  -- only from that session, still waiting. No foreign key: sessions end by
  -- deletion, and the row stays as the record.
  session_id uuid NOT NULL,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  created_at timestamptz NOT NULL,
  created_xact xid8 NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  used_xact xid8,
  -- The waiting sign-in that used it: the one that asked, or a later one of
  -- the same person (the first may have run out its 10 minutes).
  used_session_id uuid,
  superseded_at timestamptz,
  CHECK (expires_at = created_at + interval '30 minutes'),
  CHECK ((used_at IS NULL) = (used_xact IS NULL)),
  CHECK ((used_at IS NULL) = (used_session_id IS NULL)),
  CHECK (used_at IS NULL OR superseded_at IS NULL)
);

CREATE INDEX second_step_lost_code_links_user
  ON public.second_step_lost_code_links (user_id, created_at);
CREATE INDEX second_step_lost_code_links_session
  ON public.second_step_lost_code_links (session_id);

-- Made only for a person with a set-up in use (or a reset's set-up to
-- finish), from their own live sign-in
-- waiting for its second step, while the setting allows it; unused, stamped
-- now; at most one a minute and 3 an hour per person, 3 per sign-in.
CREATE FUNCTION public.second_step_lost_code_links_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT (NEW.used_at IS NULL AND NEW.used_xact IS NULL AND NEW.used_session_id IS NULL
          AND NEW.superseded_at IS NULL) THEN
    RAISE EXCEPTION 'A new reset link is unused.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_lost_code_links_new';
  END IF;
  NEW.created_at := clock_timestamp();
  NEW.created_xact := pg_current_xact_id();
  NEW.expires_at := NEW.created_at + interval '30 minutes';
  -- One at a time per person, so the limits below count every link (the
  -- user row first, as every other path locks).
  PERFORM 1 FROM public.users WHERE id = NEW.user_id AND disabled_at IS NULL FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'That account can''t be sent a reset link.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_lost_code_links_new';
  END IF;
  IF NOT public.sign_in_lost_code_by_email_allowed() THEN
    RAISE EXCEPTION 'The sign-in rules don''t allow resetting a lost code by email.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_lost_code_links_off';
  END IF;
  IF NOT EXISTS (
      SELECT 1 FROM public.sessions s
      WHERE s.id = NEW.session_id AND s.user_id = NEW.user_id AND s.stage = 'second_step'
        AND public.session_live(s)
        AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)) THEN
    RAISE EXCEPTION 'A reset link is sent only for that person''s own sign-in waiting for its second step.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_lost_code_links_session';
  END IF;
  -- Someone with a set-up in use, or one setting up again after a reset
  -- (whose emailed set-up code may be the thing they lost).
  IF NOT (EXISTS (SELECT 1 FROM public.second_factors f
                  WHERE f.user_id = NEW.user_id AND f.state = 'active')
          OR public.second_step_token_required(NEW.user_id)) THEN
    RAISE EXCEPTION 'Only someone with two-step sign-in set up is sent a reset link.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_lost_code_links_factor';
  END IF;
  IF public.second_step_lost_code_after_reset(NEW.user_id) THEN
    RAISE EXCEPTION 'No reset link for 7 days after a password reset the person asked for.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_lost_code_links_after_reset';
  END IF;
  IF EXISTS (
      SELECT 1 FROM public.second_step_lost_code_links l
      WHERE l.user_id = NEW.user_id AND l.created_at > NEW.created_at - interval '1 minute') THEN
    RAISE EXCEPTION 'A new reset link waits a minute after the last one.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_lost_code_links_too_soon';
  END IF;
  IF (SELECT count(*) FROM public.second_step_lost_code_links l
      WHERE l.user_id = NEW.user_id AND l.created_at > NEW.created_at - interval '1 hour') >= 3
     OR (SELECT count(*) FROM public.second_step_lost_code_links l
         WHERE l.session_id = NEW.session_id) >= 3 THEN
    RAISE EXCEPTION 'Too many reset links sent; wait a while.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_lost_code_links_limit';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER second_step_lost_code_links_check_new BEFORE INSERT
  ON public.second_step_lost_code_links
  FOR EACH ROW EXECUTE FUNCTION public.second_step_lost_code_links_check_new();

-- A new link supersedes the person's older live ones: one live link each.
CREATE FUNCTION public.second_step_lost_code_links_supersede() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  UPDATE public.second_step_lost_code_links
  SET superseded_at = clock_timestamp()
  WHERE user_id = NEW.user_id AND id <> NEW.id AND used_at IS NULL AND superseded_at IS NULL;
  RETURN NULL;
END
$$;

CREATE TRIGGER second_step_lost_code_links_supersede AFTER INSERT
  ON public.second_step_lost_code_links
  FOR EACH ROW EXECUTE FUNCTION public.second_step_lost_code_links_supersede();

-- Used once, before it expires, while it is the person's live link, the
-- setting allows it and the account is enabled, from the sign-in that asked
-- for it or a later one of theirs, still waiting for its second step (the
-- password typed), while the person still has a set-up (or a reset's set-up
-- to finish); or superseded by a
-- newer link made in this transaction. Nothing else changes.
CREATE FUNCTION public.second_step_lost_code_links_check_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.superseded_at IS DISTINCT FROM OLD.superseded_at THEN
    IF NOT (OLD.superseded_at IS NULL AND OLD.used_at IS NULL AND NEW.superseded_at IS NOT NULL
            AND NEW.used_at IS NULL AND NEW.used_xact IS NULL AND NEW.used_session_id IS NULL
            AND EXISTS (
              SELECT 1 FROM public.second_step_lost_code_links n
              WHERE n.user_id = OLD.user_id AND n.id <> OLD.id
                AND n.created_xact = pg_current_xact_id() AND n.created_at >= now())) THEN
      RAISE EXCEPTION 'A reset link is superseded only by a newer one.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'second_step_lost_code_links_use';
    END IF;
    NEW.superseded_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF NEW.used_at IS DISTINCT FROM OLD.used_at OR NEW.used_xact IS DISTINCT FROM OLD.used_xact
     OR NEW.used_session_id IS DISTINCT FROM OLD.used_session_id THEN
    IF NOT (OLD.used_at IS NULL AND OLD.superseded_at IS NULL AND NEW.used_at IS NOT NULL
            AND OLD.expires_at > clock_timestamp()
            AND public.sign_in_lost_code_by_email_allowed()
            AND EXISTS (SELECT 1 FROM public.users u
                        WHERE u.id = OLD.user_id AND u.disabled_at IS NULL)
            AND EXISTS (
              SELECT 1 FROM public.sessions s
              WHERE s.id = NEW.used_session_id AND s.user_id = OLD.user_id
                AND s.stage = 'second_step' AND public.session_live(s)
                AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)
                AND (s.id = OLD.session_id OR s.signed_in_at >= OLD.created_at))
            AND (EXISTS (SELECT 1 FROM public.second_factors f
                         WHERE f.user_id = OLD.user_id AND f.state = 'active')
                 OR public.second_step_token_required(OLD.user_id))
            AND NOT public.second_step_lost_code_after_reset(OLD.user_id)) THEN
      RAISE EXCEPTION 'A reset link is used once, before it expires, from the sign-in that asked for it.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'second_step_lost_code_links_use';
    END IF;
    NEW.used_at := clock_timestamp();
    NEW.used_xact := pg_current_xact_id();
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'A reset link is only used or superseded.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'second_step_lost_code_links_use';
END
$$;

CREATE TRIGGER second_step_lost_code_links_check_change BEFORE UPDATE
  ON public.second_step_lost_code_links
  FOR EACH ROW EXECUTE FUNCTION public.second_step_lost_code_links_check_change();

CREATE TRIGGER zzzz_second_step_lost_code_links_keep_identity BEFORE UPDATE
  ON public.second_step_lost_code_links
  FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity(
    'id', 'user_id', 'session_id', 'token_hash', 'created_at', 'created_xact', 'expires_at');

-- Links are kept (the change log reads them): no DELETE or TRUNCATE for the
-- writer, and TRUNCATE is refused here too.
CREATE FUNCTION public.second_step_lost_code_links_keep() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Reset links are kept.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'second_step_lost_code_links_kept';
END
$$;

CREATE TRIGGER second_step_lost_code_links_no_truncate BEFORE TRUNCATE
  ON public.second_step_lost_code_links
  FOR EACH STATEMENT EXECUTE FUNCTION public.second_step_lost_code_links_keep();

-- Whether person u's reset link was used in this transaction.
CREATE FUNCTION public.second_step_lost_code_here(u uuid) RETURNS boolean
LANGUAGE sql VOLATILE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.second_step_lost_code_links l
    WHERE l.user_id = u AND l.used_xact = pg_current_xact_id() AND l.used_at >= now())
$$;

-- ---------------------------------------------------------------------------
-- An enrolment token made from a used reset link (D-077's rule, with the
-- link's own token as the set-up code): no system manager's pass.

ALTER TABLE public.second_step_enrolment_tokens ALTER COLUMN created_by_pass DROP NOT NULL;
ALTER TABLE public.second_step_enrolment_tokens ADD COLUMN created_by_link uuid;
ALTER TABLE public.second_step_enrolment_tokens
  ADD CONSTRAINT second_step_enrolment_tokens_maker
  CHECK ((created_by_pass IS NULL) <> (created_by_link IS NULL));

-- 0014's guard, with S-422's links (marked).
CREATE OR REPLACE FUNCTION public.second_step_enrolment_tokens_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT (NEW.used_at IS NULL AND NEW.presented_at IS NULL AND NEW.presented_xact IS NULL
          AND NEW.presented IS NULL) THEN
    RAISE EXCEPTION 'A new enrolment token is unused.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_enrolment_tokens_new';
  END IF;
  NEW.created_at := clock_timestamp();
  NEW.order_no := public.second_step_next_order();
  IF NEW.created_by_link IS NOT NULL THEN
    -- S-422: the person's own reset link, used in this transaction, with
    -- the same token, for at most 30 minutes.
    IF NOT (NEW.expires_at <= NEW.created_at + interval '30 minutes' AND EXISTS (
        SELECT 1 FROM public.second_step_lost_code_links l
        WHERE l.id = NEW.created_by_link AND l.user_id = NEW.user_id
          AND l.token_hash = NEW.token_hash
          AND l.used_xact = pg_current_xact_id() AND l.used_at >= now())) THEN
      RAISE EXCEPTION 'Enrolment tokens are made only by a system admin''s reset or the person''s reset link.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_enrolment_tokens_new';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
      SELECT 1 FROM public.second_step_passes p JOIN public.users a ON a.id = p.user_id
      WHERE p.id = NEW.created_by_pass AND p.purpose = 'admin_reset'
        AND p.target_user_id = NEW.user_id AND public.second_step_pass_here(p)
        AND a.system_admin AND a.disabled_at IS NULL) THEN
    RAISE EXCEPTION 'Enrolment tokens are made only by a system admin''s reset.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_enrolment_tokens_new';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER zzzz_second_step_enrolment_tokens_keep_identity
  ON public.second_step_enrolment_tokens;
CREATE TRIGGER zzzz_second_step_enrolment_tokens_keep_identity BEFORE UPDATE
  ON public.second_step_enrolment_tokens
  FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity(
    'user_id', 'token_hash', 'created_by_pass', 'created_by_link', 'created_at', 'order_no');

-- 0363's factor guard, with S-422's reset link (marked): a set-up in use or
-- being made is revoked by the person's own link used in this transaction.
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
      IF OLD.replaces IS NOT NULL
         AND NOT public.second_step_move_code_here(OLD.user_id, OLD.replaces,
                                                    OLD.enrol_session_id) THEN
        -- T-104d: the person's emailed (or recovery) code too, not only
        -- the new app's.
        RAISE EXCEPTION 'Moving to an authenticator needs the emailed code too.'
          USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_factors_move';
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
          AND EXISTS (
            SELECT 1 FROM public.second_factors g
            WHERE g.replaces = OLD.id AND g.user_id = OLD.user_id
              AND g.kind = 'totp' AND g.state = 'active'
              AND g.confirmed_xact = pg_current_xact_id() AND g.confirmed_at >= now()
              AND public.second_step_move_code_here(OLD.user_id, OLD.id, g.enrol_session_id)) THEN
      -- T-104d: revoked by its replacement's confirmation, never on its
      -- own: only once the authenticator replacing it has been confirmed in
      -- this transaction (which needs the app's next link and the emailed
      -- code's pass).
      NEW.revoked_at := clock_timestamp();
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
          AND a.system_admin AND a.disabled_at IS NULL
          -- T-104d's review: an emailed code never resets an authenticator;
          -- S-309: nor does the password alone (0363's pass guard checks it
          -- first; this holds if a move confirms one meanwhile).
          AND NOT (OLD.kind = 'totp' AND p.method IN ('email', 'password'))) THEN
      NEW.revoked_at := clock_timestamp();
    ELSIF NEW.state = 'revoked' AND NEW.revoked_by_pass IS NULL AND NOT moved
          AND public.second_step_lost_code_here(OLD.user_id) THEN
      -- S-422: the person's own reset link, used in this transaction (its
      -- guard checked the token, its life, its sign-in and the setting).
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

-- 0271's "a reset factor ends every session of its person", with S-422's
-- reset link (marked).
CREATE OR REPLACE FUNCTION public.second_factors_reset_ends_sessions() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  keep uuid;
  kept public.sessions;
  valid_after timestamptz;
  t timestamptz;
  span integer;
BEGIN
  IF NEW.kind = 'email' AND NEW.revoked_by_pass IS NULL THEN
    SELECT g.enrol_session_id INTO keep FROM public.second_factors g
    WHERE g.replaces = NEW.id AND g.user_id = NEW.user_id
      AND g.kind = 'totp' AND g.state = 'active' AND g.confirmed_xact = pg_current_xact_id();
    IF FOUND THEN
      SELECT s.* INTO kept FROM public.sessions s
      WHERE s.id = keep AND s.user_id = NEW.user_id AND s.stage = 'full'
        AND public.session_live(s)
      FOR UPDATE;
      -- 0010's triggers end every session of the person, this one too.
      UPDATE public.users SET sessions_valid_after = greatest(sessions_valid_after, clock_timestamp())
      WHERE id = NEW.user_id
      RETURNING sessions_valid_after INTO valid_after;
      DELETE FROM public.sessions WHERE user_id = NEW.user_id;
      -- The confirming session again, signed in after the new time. A time
      -- ahead of the clock (a server clock that stepped back) leaves it
      -- ended: the person signs in again.
      IF kept.id IS NOT NULL AND valid_after < clock_timestamp() + interval '1 second' THEN
        LOOP
          t := clock_timestamp();
          EXIT WHEN t > valid_after;
        END LOOP;
        span := least(86400, greatest(3600, kept.idle_seconds,
                  ceil(extract(epoch FROM kept.expires_at - t))::integer));
        INSERT INTO public.sessions
          (id, token_hash, user_id, organization_id, stage, signed_in_at, created_at,
           last_seen_at, rotated_at, password_at, second_step_at, second_step_pass,
           idle_seconds, absolute_seconds, expires_at, client_label)
        VALUES (kept.id, kept.token_hash, kept.user_id, kept.organization_id, 'full', t, t,
                t, t, t, t, kept.second_step_pass,
                kept.idle_seconds, span, t + make_interval(secs => span), kept.client_label);
      END IF;
      RETURN NULL;
    END IF;
  END IF;
  -- S-422: revoked by the person's own reset link: their other sessions
  -- end, the waiting sign-in that used the link stays (it sets up again,
  -- and it still needs the link's token to). A session made meanwhile by
  -- another transaction is only ever waiting for a second step that no
  -- longer exists, or is deleted here once its promotion commits.
  IF NEW.revoked_by_pass IS NULL THEN
    SELECT l.used_session_id INTO keep FROM public.second_step_lost_code_links l
    WHERE l.user_id = NEW.user_id AND l.used_xact = pg_current_xact_id()
      AND l.used_at >= now();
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

-- Every guard trigger fires in replica mode too (D-067).
ALTER TABLE public.second_step_lost_code_links
  ENABLE ALWAYS TRIGGER second_step_lost_code_links_check_new;
ALTER TABLE public.second_step_lost_code_links
  ENABLE ALWAYS TRIGGER second_step_lost_code_links_supersede;
ALTER TABLE public.second_step_lost_code_links
  ENABLE ALWAYS TRIGGER second_step_lost_code_links_check_change;
ALTER TABLE public.second_step_lost_code_links
  ENABLE ALWAYS TRIGGER zzzz_second_step_lost_code_links_keep_identity;
ALTER TABLE public.second_step_lost_code_links
  ENABLE ALWAYS TRIGGER second_step_lost_code_links_no_truncate;
ALTER TABLE public.second_step_enrolment_tokens
  ENABLE ALWAYS TRIGGER zzzz_second_step_enrolment_tokens_keep_identity;
