-- A way out when the desktop's secret key is truly lost (S-034g, D-129).
-- Built as 0073; renumbered 0117 at its review (main had reached 0074, and
-- 0117 is above every number the sprint reserved).
--
-- Two-step set-ups are sealed with OCULUS_SECRET_KEY (D-077). If that key is
-- gone (no backup), nobody's authenticator code can be checked again and
-- the desktop launcher refuses to start (it would lock everyone out). An
-- admin reset needs a system admin's own second step, which may be just as
-- impossible. The way out is `npm run desktop:two-step-reset`, run by the
-- database's owner: it revokes every set-up sealed with a key it doesn't
-- have, and everyone sets up two-step sign-in again at their next sign-in.
--
-- second_factor_key_losses: one row per such reset, written only by the
-- owner (the writer has SELECT only, roles.ts), with the fingerprints of the
-- keys that still open and how many set-ups were revoked. The factor guard
-- (0014's second_factors_check_change, replaced below) lets a pending or
-- active set-up be revoked with no admin pass only in the transaction that
-- wrote such a row. With only the writer's password nobody can do that: the
-- writer can't insert the row. (The owner could disable the triggers anyway;
-- this way the reset is logged and the guard stays on.)
--
-- The change log (system_events, 0030): kind `second_factors_key_lost`, with
-- the number of set-ups revoked (factor_count), and no actor (the command
-- line). The reset ends every session (0014's trigger ends the revoked
-- people's; the command ends the rest).
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.second_factor_key_losses (
  id uuid PRIMARY KEY
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_xact xid8 NOT NULL DEFAULT pg_current_xact_id(),
  -- The fingerprints (8 bytes, hex) of the keys that still open set-ups;
  -- every live set-up sealed with another key is revoked.
  kept_key_ids text[] NOT NULL CONSTRAINT second_factor_key_losses_ids_shape
    CHECK (array_position(kept_key_ids, NULL) IS NULL
           AND cardinality(kept_key_ids) <= 16
           AND array_to_string(kept_key_ids, ',') ~ '^([0-9a-f]{16}(,[0-9a-f]{16})*)?$'),
  revoked_count integer NOT NULL DEFAULT 0
    CONSTRAINT second_factor_key_losses_count_range CHECK (revoked_count >= 0)
);

CREATE FUNCTION public.second_factor_key_losses_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp()
     OR NEW.created_xact IS DISTINCT FROM pg_current_xact_id() THEN
    RAISE EXCEPTION 'A key loss is recorded when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_factor_key_losses_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER second_factor_key_losses_check_new
  BEFORE INSERT ON public.second_factor_key_losses
  FOR EACH ROW EXECUTE FUNCTION public.second_factor_key_losses_check_new();

-- The count is filled in once, in the same transaction; nothing else changes.
CREATE FUNCTION public.second_factor_key_losses_check_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP <> 'UPDATE' OR OLD.created_xact IS DISTINCT FROM pg_current_xact_id()
     OR NEW.id IS DISTINCT FROM OLD.id OR NEW.occurred_at IS DISTINCT FROM OLD.occurred_at
     OR NEW.created_xact IS DISTINCT FROM OLD.created_xact
     OR NEW.kept_key_ids IS DISTINCT FROM OLD.kept_key_ids THEN
    RAISE EXCEPTION 'A recorded key loss is never changed or removed.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_factor_key_losses_append_only';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER second_factor_key_losses_check_change
  BEFORE UPDATE OR DELETE ON public.second_factor_key_losses
  FOR EACH ROW EXECUTE FUNCTION public.second_factor_key_losses_check_change();

CREATE TRIGGER second_factor_key_losses_no_truncate
  BEFORE TRUNCATE ON public.second_factor_key_losses
  FOR EACH STATEMENT EXECUTE FUNCTION public.second_factor_key_losses_check_change();

ALTER TABLE public.second_factor_key_losses
  ENABLE ALWAYS TRIGGER second_factor_key_losses_check_new;
ALTER TABLE public.second_factor_key_losses
  ENABLE ALWAYS TRIGGER second_factor_key_losses_check_change;
ALTER TABLE public.second_factor_key_losses
  ENABLE ALWAYS TRIGGER second_factor_key_losses_no_truncate;

-- Whether a key loss was recorded in this transaction (and not restored
-- from elsewhere: it was made after this transaction started).
CREATE FUNCTION public.second_factor_key_loss_here() RETURNS boolean
LANGUAGE sql VOLATILE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.second_factor_key_losses k
    WHERE k.created_xact = pg_current_xact_id() AND k.occurred_at >= now())
$$;

-- The factor guard, as 0014 with one more way to revoke (marked S-034g).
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
    IF NOT (sha256(NEW.ratchet_anchor) = OLD.ratchet_anchor) IS TRUE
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
    IF OLD.state = 'pending' AND NEW.state = 'active' AND moved THEN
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

-- The change log: the reset's own kind, with how many set-ups it revoked.
ALTER TABLE public.system_events ADD COLUMN factor_count integer
  CONSTRAINT system_events_factor_count_range CHECK (factor_count IS NULL OR factor_count >= 0);
ALTER TABLE public.system_events DROP CONSTRAINT system_events_kind_known;
ALTER TABLE public.system_events ADD CONSTRAINT system_events_kind_known
  CHECK (kind IN ('update_installed', 'update_rolled_back',
                  'files_trashed', 'files_deleted', 'files_restored',
                  'second_factors_key_lost'));
ALTER TABLE public.system_events DROP CONSTRAINT system_events_shape;
ALTER TABLE public.system_events ADD CONSTRAINT system_events_shape
  CHECK (CASE WHEN kind IN ('update_installed', 'update_rolled_back')
              THEN version IS NOT NULL AND file_count IS NULL AND byte_count IS NULL
                AND factor_count IS NULL
              WHEN kind = 'second_factors_key_lost'
              THEN version IS NULL AND from_version IS NULL AND file_count IS NULL
                AND byte_count IS NULL AND factor_count IS NOT NULL AND actor_id IS NULL
              ELSE version IS NULL AND from_version IS NULL
                AND file_count IS NOT NULL AND byte_count IS NOT NULL
                AND factor_count IS NULL END);

-- The reset's change-log line is written only by the reset (S-034g's
-- review): the writer may insert into system_events (updates and purges log
-- there), so without this it could add a false "two-step sign-in was reset
-- for everyone" line. The line is allowed only in a transaction that
-- recorded a key loss, which only the owner can. An AFTER trigger, so the
-- table's own checks (kind, shape) answer first.
CREATE FUNCTION public.system_events_check_key_loss() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT public.second_factor_key_loss_here() THEN
    RAISE EXCEPTION 'A key loss is logged only by the reset that recorded it.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_events_key_loss';
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER system_events_check_key_loss
  AFTER INSERT ON public.system_events
  FOR EACH ROW WHEN (NEW.kind = 'second_factors_key_lost')
  EXECUTE FUNCTION public.system_events_check_key_loss();

ALTER TABLE public.system_events ENABLE ALWAYS TRIGGER system_events_check_key_loss;
