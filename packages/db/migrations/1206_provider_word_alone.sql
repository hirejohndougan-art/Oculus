-- A provider's word alone never signs anyone in (full review run F03, S-1522
-- and S-1525; D-1206).
--
-- A sign-in begun with a provider (0569, 0834) has no password typed, only
-- the provider's word, and the provider is often the person's mailbox too.
-- D-417 asks everyone's own second step after it. Two rules written for a
-- typed password also took such a sign-in:
--
-- 1. 0403's password alone, for someone whose own method the sign-in rules no
--    longer allow: with only the password ticked, the provider's word was
--    enough by itself.
-- 2. 0567's "Lost your code?" link, which needs the password and the mailbox
--    (D-414): from a provider's sign-in the mailbox alone replaced the
--    person's authenticator app.
--
-- Both are refused now, each by a trigger of its own beside the guards of
-- 0422 and 0567, which stay as they are, with those guards' constraint
-- names, so the server answers as it does for them. The person uses their
-- code or a recovery code, or signs in with their password instead.
-- Entering the password again later in such a session (`reauth`) is a
-- password typed and checked, so that stands.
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

CREATE FUNCTION public.second_step_lost_code_links_provider() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM public.sessions s
               WHERE s.id = NEW.session_id AND s.signed_in_with IS NOT NULL) THEN
      RAISE EXCEPTION 'A reset link is sent only from a sign-in whose password was typed.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'second_step_lost_code_links_session';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM public.sessions s
                WHERE s.id = NEW.used_session_id AND s.signed_in_with IS NOT NULL) THEN
    RAISE EXCEPTION 'A reset link is used only from a sign-in whose password was typed.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_lost_code_links_use';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER second_step_lost_code_links_provider
  BEFORE INSERT OR UPDATE ON public.second_step_lost_code_links
  FOR EACH ROW EXECUTE FUNCTION public.second_step_lost_code_links_provider();
ALTER TABLE public.second_step_lost_code_links
  ENABLE ALWAYS TRIGGER second_step_lost_code_links_provider;
