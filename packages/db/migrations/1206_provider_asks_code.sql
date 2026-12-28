-- A sign-in a provider began never completes with the password alone (full
-- review run F03, S-1522).
--
-- 0403 lets someone whose own method the sign-in rules no longer allow sign
-- in with the password alone. A sign-in begun with a provider (0569, 0834)
-- has no password: only the provider's word. Under those rules that word was
-- enough by itself, for people who all have an authenticator app in use,
-- though D-417 says it never is. Now a `password` pass is refused for the
-- sign-in of such a session, and the person's own code is asked for.
--
-- Entering the password again later in such a session (`reauth`) is a
-- password typed and checked, so it stands.
--
-- A trigger of its own, beside 0422's guard, which stays as it is.
CREATE FUNCTION public.second_step_passes_provider() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.sessions s
             WHERE s.id = NEW.session_id AND s.signed_in_with IS NOT NULL) THEN
    RAISE EXCEPTION 'A sign-in with a provider needs the person''s own second step.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_passes_password';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER second_step_passes_provider
  BEFORE INSERT ON public.second_step_passes
  FOR EACH ROW WHEN (NEW.method = 'password' AND NEW.purpose = 'sign_in')
  EXECUTE FUNCTION public.second_step_passes_provider();
ALTER TABLE public.second_step_passes ENABLE ALWAYS TRIGGER second_step_passes_provider;
