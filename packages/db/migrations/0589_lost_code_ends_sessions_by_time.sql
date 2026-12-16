-- A used "lost your code?" link ends the person's sessions by time (S-441,
-- D-561; filed from S-422's independent review, D-414). Amends 0567.
--
-- Until now a used link deleted the person's other sessions without moving
-- `sessions_valid_after`, unlike every other "end this person's sessions"
-- (0010, 0014, 0271). So a password reset link sent before (0015 takes only
-- one made after the time) stayed usable, and a session another
-- transaction inserted meanwhile, which the DELETE can't see, wasn't ended.
-- Now, as 0271 does for a move: the time moves to now (0010's triggers end
-- every session of the person), and the waiting sign-in that used the link
-- is made again in the same transaction, with the same id and token,
-- signed in after the new time, still waiting for its second step. Its
-- password counts as entered then: the person typed it in the last 10
-- minutes (a waiting sign-in lives no longer), and it gets a new 10, so
-- the full session it becomes counts as signed in recently (10 minutes,
-- the sensitive changes' rule) until up to 10 minutes later than it would
-- have: the trade 0271 makes for a move, as sessions_check_new takes a
-- waiting sign-in only with its password at its start.
--
-- The link's own transaction calls this (lost-code.ts) and so does 0567's
-- session-ending trigger when the set-up in use is revoked by the link. It
-- works only with the person's reset link used in this transaction, and it
-- answers how many of the person's other sessions it ended.
CREATE FUNCTION public.second_step_lost_code_end_sessions(u uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  keep uuid;
  kept public.sessions;
  valid_after timestamptz;
  t timestamptz;
  ended integer;
BEGIN
  SELECT l.used_session_id INTO keep FROM public.second_step_lost_code_links l
  WHERE l.user_id = u AND l.used_xact = pg_current_xact_id() AND l.used_at >= now();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only a reset link used in this transaction ends sessions this way.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_lost_code_links_use';
  END IF;
  SELECT s.* INTO kept FROM public.sessions s
  WHERE s.id = keep AND s.user_id = u AND s.stage = 'second_step' AND public.session_live(s)
  FOR UPDATE;
  SELECT count(*)::integer INTO ended FROM public.sessions WHERE user_id = u AND id <> keep;
  -- 0010's triggers end every session of the person, this one too.
  UPDATE public.users SET sessions_valid_after = greatest(sessions_valid_after, clock_timestamp())
  WHERE id = u
  RETURNING sessions_valid_after INTO valid_after;
  DELETE FROM public.sessions WHERE user_id = u;
  -- The waiting sign-in again, after the new time. A time ahead of the
  -- clock (a server clock that stepped back) would leave it ended, with a
  -- set-up offered to no sign-in: the link's use is refused instead, and
  -- nothing it did stays (independent review of S-441).
  IF kept.id IS NULL OR valid_after >= clock_timestamp() + interval '1 second' THEN
    RAISE EXCEPTION 'The sign-in that used the reset link can''t be kept.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_lost_code_links_use';
  END IF;
  LOOP
    t := clock_timestamp();
    EXIT WHEN t > valid_after;
  END LOOP;
  INSERT INTO public.sessions
    (id, token_hash, user_id, organization_id, stage, signed_in_at, created_at,
     last_seen_at, rotated_at, password_at, idle_seconds, absolute_seconds, expires_at,
     client_label)
  VALUES (kept.id, kept.token_hash, kept.user_id, kept.organization_id, 'second_step', t, t,
          t, t, t, kept.idle_seconds, kept.absolute_seconds, t + interval '10 minutes',
          kept.client_label);
  RETURN ended;
END
$$;

-- 0567's "a reset factor ends every session of its person", with the reset
-- link's branch ending them by time (marked).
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
  -- S-422, S-441: revoked by the person's own reset link: every session
  -- ends by time, and the waiting sign-in that used the link is made again
  -- after it (it sets up again, and it still needs the link's token to).
  IF NEW.revoked_by_pass IS NULL AND public.second_step_lost_code_here(NEW.user_id) THEN
    PERFORM public.second_step_lost_code_end_sessions(NEW.user_id);
    RETURN NULL;
  END IF;
  UPDATE public.users SET sessions_valid_after = greatest(sessions_valid_after, clock_timestamp())
  WHERE id = NEW.user_id;
  DELETE FROM public.sessions WHERE user_id = NEW.user_id;
  RETURN NULL;
END
$$;
