-- Confirming it's you with the organization's own account (S-442, D-740;
-- amends D-417 and D-052).
--
-- 1. sessions.signed_in_with: the provider that stood in for the password at
--    sign-in, NULL for a password. It never changes. Not a foreign key: a
--    removed provider leaves the mark, which then opens nothing.
-- 2. A sign-in with a provider no longer counts as a password just entered:
--    the provider may have let the person through without asking them for
--    anything. Its password_at is a day before the sign-in, so every check
--    of "in the last 10 minutes" (here and in the functions of 0268, 0321,
--    0339, 0422 and 0428) asks them to confirm first.
-- 3. sign_in_provider_states.session_id: the signed-in session a trip to the
--    provider is to confirm, NULL for a sign-in.
-- 4. sign_in_provider_reentries: that the person of a session just signed in
--    again there. One per session, made now, never changed, deleted when it
--    is used with Oculus's own code.
--
-- What this can't keep, as for the password (0014): the server checks the
-- provider's answer, so whoever holds the writer role can write one. Oculus's
-- own code is still the database's: password_at moves only with a reauth pass.

ALTER TABLE public.sessions ADD COLUMN signed_in_with uuid;

ALTER TABLE public.sessions DROP CONSTRAINT sessions_check1;
ALTER TABLE public.sessions ADD CONSTRAINT sessions_times_after_sign_in
  CHECK (created_at >= signed_in_at AND last_seen_at >= signed_in_at
         AND rotated_at >= signed_in_at
         AND (password_at >= signed_in_at
              OR (signed_in_with IS NOT NULL
                  AND password_at = signed_in_at - interval '24 hours')));

-- 0010's, with signed_in_with.
DROP TRIGGER zzzz_sessions_keep_identity ON public.sessions;
CREATE TRIGGER zzzz_sessions_keep_identity BEFORE UPDATE ON public.sessions
  FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity(
    'id', 'user_id', 'signed_in_at', 'created_at', 'idle_seconds', 'absolute_seconds',
    'client_label', 'signed_in_with');
ALTER TABLE public.sessions ENABLE ALWAYS TRIGGER zzzz_sessions_keep_identity;

-- 0271's, with a provider's sign-in (part 2); a session made again from
-- another keeps its mark.
CREATE OR REPLACE FUNCTION public.sessions_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  -- When the password counts as last entered: the sign-in's own time, or a
  -- day before it when a provider stood in for the password (S-442).
  entered timestamptz := CASE WHEN NEW.signed_in_with IS NULL THEN NEW.signed_in_at
                              ELSE NEW.signed_in_at - interval '24 hours' END;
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
    IF NOT (NEW.signed_in_at = NEW.created_at AND NEW.password_at = entered
            AND NEW.second_step_pass IS NULL) THEN
      RAISE EXCEPTION 'A session waiting for its second step starts at its password.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'sessions_new_pending';
    END IF;
  ELSIF NEW.signed_in_with IS NULL
        AND NEW.signed_in_at = NEW.created_at AND NEW.password_at = NEW.signed_in_at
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
  ELSIF NOT (NEW.password_at = entered AND NEW.second_step_pass IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.sessions o
      WHERE o.user_id = NEW.user_id AND o.id <> NEW.id AND o.stage = 'full'
        AND o.signed_in_at = NEW.signed_in_at AND o.second_step_at = NEW.second_step_at
        AND o.second_step_pass = NEW.second_step_pass
        AND o.signed_in_with IS NOT DISTINCT FROM NEW.signed_in_with
        AND o.idle_seconds = NEW.idle_seconds AND o.absolute_seconds = NEW.absolute_seconds
        AND public.session_live(o))) THEN
    RAISE EXCEPTION 'A full session is only made by promotion or by switching organization.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'sessions_new_full';
  END IF;
  RETURN NEW;
END
$$;

ALTER TABLE public.sign_in_provider_states
  ADD COLUMN session_id uuid REFERENCES public.sessions (id) ON DELETE CASCADE;
CREATE INDEX sign_in_provider_states_by_session
  ON public.sign_in_provider_states (session_id) WHERE session_id IS NOT NULL;

-- 0569's, with session_id fixed too.
CREATE OR REPLACE FUNCTION public.sign_in_provider_states_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.used_at IS NOT NULL OR NEW.created_at > clock_timestamp() + interval '1 second'
       OR NEW.created_at < clock_timestamp() - interval '1 minute' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'sign_in_provider_states_new',
        MESSAGE = 'A sign-in state starts unused, now.';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.used_at IS NOT NULL OR NEW.used_at IS NULL
     OR NEW.state_hash IS DISTINCT FROM OLD.state_hash
     OR NEW.provider_id IS DISTINCT FROM OLD.provider_id
     OR NEW.session_id IS DISTINCT FROM OLD.session_id
     OR NEW.code_challenge IS DISTINCT FROM OLD.code_challenge
     OR NEW.nonce IS DISTINCT FROM OLD.nonce
     OR NEW.redirect_uri IS DISTINCT FROM OLD.redirect_uri
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
     OR OLD.expires_at <= clock_timestamp()
     OR NEW.used_at < clock_timestamp() - interval '1 second' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'sign_in_provider_states_once',
      MESSAGE = 'A sign-in state is used once, before it runs out.';
  END IF;
  RETURN NEW;
END
$$;

CREATE TABLE public.sign_in_provider_reentries (
  session_id uuid PRIMARY KEY REFERENCES public.sessions (id) ON DELETE CASCADE,
  provider_id uuid NOT NULL REFERENCES public.sign_in_providers (id) ON DELETE CASCADE,
  confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX sign_in_provider_reentries_by_provider
  ON public.sign_in_provider_reentries (provider_id);

CREATE FUNCTION public.sign_in_provider_reentries_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'sign_in_provider_reentries_fixed',
      MESSAGE = 'A confirmation at a provider is made and used, never changed.';
  END IF;
  IF NEW.confirmed_at < now() OR NEW.confirmed_at > clock_timestamp() THEN
    RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'sign_in_provider_reentries_now',
      MESSAGE = 'A confirmation at a provider is made now.';
  END IF;
  IF NOT EXISTS (
      SELECT 1 FROM public.sessions s
      WHERE s.id = NEW.session_id AND s.stage = 'full' AND s.signed_in_with = NEW.provider_id
        AND public.session_live(s)) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'sign_in_provider_reentries_session',
      MESSAGE = 'Only the provider a session signed in with confirms it.';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER sign_in_provider_reentries_guard
  BEFORE INSERT OR UPDATE ON public.sign_in_provider_reentries
  FOR EACH ROW EXECUTE FUNCTION public.sign_in_provider_reentries_guard();
ALTER TABLE public.sign_in_provider_reentries
  ENABLE ALWAYS TRIGGER sign_in_provider_reentries_guard;
