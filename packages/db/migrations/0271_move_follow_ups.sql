-- T-104d's follow-ups (S-166, D-232). Amends 0014 and 0268 (D-220).
--
-- 1. Ending the other sessions at a move is a time, not only a DELETE, as
--    every other "end this person's sessions" (0010, 0014): the move moves
--    the person's sessions_valid_after to now, so a session made at the
--    same moment by another transaction, which the DELETE can't see, is
--    dead too. The session that confirmed the move stays signed in: it is
--    made again in the same statement, with the same id and token, signed
--    in now (after the new time), keeping the sign-in's end (at least an
--    hour). Its password and second step count as entered now: the person
--    entered the password in the last 10 minutes and two codes just now.
--    sessions_check_new takes such a session only from the move confirmed
--    in this transaction from that same session (its emailed or recovery
--    code's pass and the app's confirmation), carrying the session's own
--    sign-in pass.
--
-- 2. A plain set-up (not a move) beside a factor in use was refused by a
--    trigger check since 0268, which two racing transactions can both pass
--    (each before the other commits), leaving a set-up that can never be
--    confirmed. The one-factor-in-use constraint now covers plain set-ups
--    too, so the database refuses the second of them in any isolation
--    level. Any such row left already is unusable and is removed.

-- ---------------------------------------------------------------------------
-- 2. One factor in use, or one plain set-up, per person.

DELETE FROM public.second_factors p
WHERE p.state = 'pending' AND p.replaces IS NULL
  AND EXISTS (SELECT 1 FROM public.second_factors a
              WHERE a.user_id = p.user_id AND a.state = 'active');

ALTER TABLE public.second_factors DROP CONSTRAINT second_factors_one_active;
ALTER TABLE public.second_factors ADD CONSTRAINT second_factors_one_active
  EXCLUDE USING btree (user_id WITH =)
  WHERE (state = 'active' OR (state = 'pending' AND replaces IS NULL))
  DEFERRABLE INITIALLY IMMEDIATE;

-- ---------------------------------------------------------------------------
-- 1. A new session: 0014's rules, and the session a move keeps.

CREATE OR REPLACE FUNCTION public.sessions_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT (NEW.created_at >= now() AND NEW.created_at <= clock_timestamp()
          AND NEW.last_seen_at = NEW.created_at AND NEW.rotated_at = NEW.created_at) THEN
    RAISE EXCEPTION 'A new session is made now.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'sessions_new_now';
  END IF;
  -- Waits for any transaction disabling the account or ending its sessions,
  -- and holds them off until this one commits; the check below then reads
  -- the account as it is after them.
  PERFORM 1 FROM public.users WHERE id = NEW.user_id FOR SHARE;
  IF NOT public.session_access_ok(NEW.user_id, NEW.organization_id, NEW.signed_in_at) THEN
    RAISE EXCEPTION 'That account can''t hold a session there.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'sessions_access';
  END IF;
  IF NEW.reauth_pass IS NOT NULL THEN
    RAISE EXCEPTION 'A new session hasn''t had the password entered again yet.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'sessions_new_full';
  END IF;
  IF NEW.stage = 'second_step' THEN
    IF NOT (NEW.signed_in_at = NEW.created_at AND NEW.password_at = NEW.signed_in_at
            AND NEW.second_step_pass IS NULL) THEN
      RAISE EXCEPTION 'A session waiting for its second step starts at its password.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'sessions_new_pending';
    END IF;
  ELSIF NEW.signed_in_at = NEW.created_at AND NEW.password_at = NEW.signed_in_at
        AND NEW.second_step_at = NEW.signed_in_at AND NEW.second_step_pass IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.second_step_passes p
          WHERE p.id = NEW.second_step_pass AND p.user_id = NEW.user_id
            AND p.session_id = NEW.id AND p.purpose = 'sign_in')
        AND EXISTS (
          SELECT 1 FROM public.second_factors g
          WHERE g.user_id = NEW.user_id AND g.enrol_session_id = NEW.id
            AND g.kind = 'totp' AND g.state = 'active' AND g.replaces IS NOT NULL
            AND g.confirmed_xact = pg_current_xact_id() AND g.confirmed_at >= now()
            AND public.second_step_move_code_here(NEW.user_id, g.replaces, NEW.id)) THEN
    -- S-166: the session that confirmed a move in this transaction, made
    -- again after the move ended every session (0271, part 1).
    NULL;
  ELSIF NOT (NEW.password_at = NEW.signed_in_at AND NEW.second_step_pass IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.sessions o
      WHERE o.user_id = NEW.user_id AND o.id <> NEW.id AND o.stage = 'full'
        AND o.signed_in_at = NEW.signed_in_at AND o.second_step_at = NEW.second_step_at
        AND o.second_step_pass = NEW.second_step_pass
        AND o.idle_seconds = NEW.idle_seconds AND o.absolute_seconds = NEW.absolute_seconds
        AND public.session_live(o))) THEN
    RAISE EXCEPTION 'A full session is only made by promotion or by switching organization.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'sessions_new_full';
  END IF;
  RETURN NEW;
END
$$;

-- 0268's "a reset factor ends every session of its person", with (S-166):
-- an email factor revoked by its replacement's confirmation moves the
-- time too (every session ends), then makes the confirming session again,
-- signed in now.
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
  UPDATE public.users SET sessions_valid_after = greatest(sessions_valid_after, clock_timestamp())
  WHERE id = NEW.user_id;
  DELETE FROM public.sessions WHERE user_id = NEW.user_id;
  RETURN NULL;
END
$$;
