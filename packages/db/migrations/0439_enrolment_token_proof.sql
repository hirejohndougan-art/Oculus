-- Keep only hashes of a presented set-up code (S-410, D-415; filed by O6
-- from S-390's review, D-380). Until now the code from a reset's email (and,
-- since 0438, a "Lost your code?" link's token) was written in plain text
-- into `second_step_enrolment_tokens.presented` by the UPDATE that presents
-- it; the trigger checked it against `token_hash` (its SHA-256) and cleared
-- it, so it was never stored, but it still travelled in the statement (and
-- so in any statement log) as the code itself.
--
-- Now the stored hash is one step further: `token_hash` is SHA-256 of the
-- **proof**, and the proof is SHA-256 of the code. A presentation writes the
-- proof (`presented_proof`, checked and cleared as before) and the trigger
-- checks `sha256(proof) = token_hash`. The code never reaches the database;
-- the proof is stored nowhere, so whoever reads the table (the writer role
-- included) still can't present a token without the email: D-077's rule
-- holds as before. Existing rows are re-hashed in place (sha256 of the
-- stored hash is exactly sha256 of their proof).

ALTER TABLE public.second_step_enrolment_tokens
  DISABLE TRIGGER second_step_enrolment_tokens_check_change;
ALTER TABLE public.second_step_enrolment_tokens
  DISABLE TRIGGER zzzz_second_step_enrolment_tokens_keep_identity;
UPDATE public.second_step_enrolment_tokens SET token_hash = sha256(token_hash);
ALTER TABLE public.second_step_enrolment_tokens
  ENABLE ALWAYS TRIGGER second_step_enrolment_tokens_check_change;
ALTER TABLE public.second_step_enrolment_tokens
  ENABLE ALWAYS TRIGGER zzzz_second_step_enrolment_tokens_keep_identity;

ALTER TABLE public.second_step_enrolment_tokens DROP COLUMN presented;
-- The proof, only in the UPDATE that presents it; checked and cleared.
ALTER TABLE public.second_step_enrolment_tokens ADD COLUMN presented_proof bytea
  CONSTRAINT second_step_enrolment_tokens_proof_cleared CHECK (presented_proof IS NULL);

-- 0438's guard, with the proof in place of the code: a link's token is the
-- set-up code, so the token's stored hash is SHA-256 of the link's (the
-- link's `token_hash` is the token's proof).
CREATE OR REPLACE FUNCTION public.second_step_enrolment_tokens_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT (NEW.used_at IS NULL AND NEW.presented_at IS NULL AND NEW.presented_xact IS NULL
          AND NEW.presented_proof IS NULL) THEN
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
          AND sha256(l.token_hash) = NEW.token_hash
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

-- 0014's presentation guard, checking the proof against the stored hash.
CREATE OR REPLACE FUNCTION public.second_step_enrolment_tokens_check_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT (OLD.expires_at > clock_timestamp()
          AND (sha256(NEW.presented_proof) = OLD.token_hash) IS TRUE
          AND NEW.expires_at = OLD.expires_at
          AND NOT EXISTS (SELECT 1 FROM public.second_step_enrolment_tokens n
                          WHERE n.user_id = OLD.user_id AND n.order_no > OLD.order_no)
          AND NOT EXISTS (SELECT 1 FROM public.second_factors c
                          WHERE c.user_id = OLD.user_id AND c.confirmed_order > OLD.order_no)) THEN
    RAISE EXCEPTION 'An enrolment token is presented, before it expires, until a factor is confirmed.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'second_step_enrolment_tokens_use';
  END IF;
  NEW.used_at := coalesce(OLD.used_at, clock_timestamp());
  NEW.presented_at := clock_timestamp();
  NEW.presented_xact := pg_current_xact_id();
  NEW.presented_proof := NULL;
  RETURN NEW;
END
$$;
