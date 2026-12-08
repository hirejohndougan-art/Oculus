-- Sessions let in by the password alone end when the sign-in rule stops
-- allowing it (S-317, D-379; filed from S-309's review, D-342). Until now
-- they lasted until they ended on their own (30 minutes unused, 12 hours at
-- most) and, for the 10 minutes after the password was entered, could still
-- make the changes that ask only for a recent sign-in.
--
-- When a change of System settings changes `secondStepMethods`, every
-- session whose sign-in (`second_step_pass`) or latest re-entry
-- (`reauth_pass`) was a `password` pass (0363) ends, in the same
-- transaction, for each person who may no longer sign in with the password
-- alone under the new rule (`password` gone from it, or, after S-366, their
-- own set-up's method ticked again). A switch copy carries its source's
-- pass, so it ends too. Sessions signed in and re-entered with a code, and
-- sessions still waiting for their second step (which need a pass the rule
-- now refuses), are left alone.
--
-- Ordering. A password-only pass reads the rule FOR SHARE in the
-- transaction that writes it and promotes the session (0363, 0403), so a
-- sign-in in flight finishes before this change takes the settings row and
-- is then ended here (each statement of the function below reads anew), and
-- one that starts after waits for this change and is refused. A copy into
-- another organization of a session let in by the password alone now also
-- reads the rule FOR SHARE (below), so a copy can't slip past the ending:
-- made before the change commits, it is ended with the rest; made after, it
-- is refused.

-- Whether `uid` may sign in with the password alone under `rule` (0403's
-- `sign_in_password_only_for` without its lock, for the rule being written).
CREATE FUNCTION public.sign_in_password_only_under(rule jsonb, uid uuid) RETURNS boolean
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  k text;
BEGIN
  IF rule IS NULL OR jsonb_typeof(rule) <> 'array' OR NOT rule @> '["password"]'::jsonb THEN
    RETURN false;
  END IF;
  SELECT c.kind INTO k FROM public.second_factors c
  WHERE c.user_id = uid AND c.state = 'active';
  IF NOT FOUND THEN
    RETURN true;
  END IF;
  RETURN CASE k
    WHEN 'totp' THEN NOT rule @> '["authenticator"]'::jsonb
    WHEN 'email' THEN NOT rule @> '["email"]'::jsonb
    ELSE false
  END;
END
$$;

CREATE FUNCTION public.system_settings_end_password_only_sessions() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  rule jsonb := NEW.settings -> 'secondStepMethods';
BEGIN
  DELETE FROM public.sessions s
  WHERE EXISTS (
      SELECT 1 FROM public.second_step_passes p
      WHERE p.method = 'password'
        AND (p.id = s.second_step_pass OR p.id = s.reauth_pass))
    AND NOT public.sign_in_password_only_under(rule, s.user_id);
  RETURN NULL;
END
$$;

CREATE TRIGGER system_settings_end_password_only_sessions
  AFTER UPDATE ON public.system_settings
  FOR EACH ROW
  WHEN (OLD.settings -> 'secondStepMethods' IS DISTINCT FROM NEW.settings -> 'secondStepMethods')
  EXECUTE FUNCTION public.system_settings_end_password_only_sessions();

ALTER TABLE public.system_settings ENABLE ALWAYS TRIGGER system_settings_end_password_only_sessions;

-- A full session made by switching organization carries its source's
-- `second_step_pass` (0014). When that was a password-only pass, the copy
-- is made only while the rule still lets its person in with the password
-- alone, read under 0403's share lock, so it is ordered against a change of
-- the rule (above).
CREATE FUNCTION public.sessions_password_only_copy() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.second_step_pass IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.second_step_passes p
                 WHERE p.id = NEW.second_step_pass AND p.method = 'password')
     AND NOT public.sign_in_password_only_for(NEW.user_id) THEN
    RAISE EXCEPTION 'A session let in by the password alone isn''t carried on once the sign-in rules stop allowing it.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'sessions_password_only';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER sessions_password_only_copy BEFORE INSERT ON public.sessions
  FOR EACH ROW EXECUTE FUNCTION public.sessions_password_only_copy();

ALTER TABLE public.sessions ENABLE ALWAYS TRIGGER sessions_password_only_copy;
