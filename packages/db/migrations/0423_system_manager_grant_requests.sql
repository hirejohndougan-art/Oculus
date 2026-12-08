-- Making a system manager needs a second one too (S-290, D-388; filed by
-- E3 from T-150b's security review; John, 2026-12-07 23:40 CT: "yes to
-- both": making a system manager is asked by one and confirmed by another,
-- as removing one is (0339), and every active system manager hears of it).
--
-- Until now one system manager made another alone (0321), so a patient one
-- could make an account of their own a system manager, wait the week 0339
-- asks of a confirmer, and then remove the other. Now, while another active
-- system manager than the maker exists, a grant (0321's
-- system_manager_grants) is taken only in the transaction that confirms an
-- open request to make that person one, asked by a different system manager
-- (system_manager_grants_second). The only active system manager still
-- makes a second alone: someone has to, and there is nobody to ask.
--
--   system_manager_grant_requests  one row per request: asked by an active
--                                  system manager with a full live session
--                                  whose password was given in the last ten
--                                  minutes, about an active account that
--                                  isn't one; confirmed once (by another
--                                  system manager, as 0339's confirmer: a
--                                  week's standing, an authenticator of
--                                  their own, a `system_manager` pass naming
--                                  the person in this transaction, within
--                                  seven days, the asker still one) or
--                                  cancelled once by an active system
--                                  manager. Never deleted.
--
-- Grants are taken one at a time (an advisory lock in the grant check), so
-- the only system manager can't make two at once, each seeing themselves
-- alone. For every writer, in replica mode too.

CREATE TABLE public.system_manager_grant_requests (
  id uuid PRIMARY KEY
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  user_id uuid NOT NULL REFERENCES public.users (id),
  requested_by uuid NOT NULL REFERENCES public.users (id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  confirmed_by uuid REFERENCES public.users (id),
  confirmed_at timestamptz,
  cancelled_by uuid REFERENCES public.users (id),
  cancelled_at timestamptz,
  CHECK (user_id <> requested_by),
  CHECK ((confirmed_by IS NULL) = (confirmed_at IS NULL)),
  CHECK ((cancelled_by IS NULL) = (cancelled_at IS NULL)),
  CHECK (confirmed_at IS NULL OR cancelled_at IS NULL),
  CHECK (confirmed_by IS NULL OR (confirmed_by <> requested_by AND confirmed_by <> user_id))
);

-- One open request per person.
CREATE UNIQUE INDEX system_manager_grant_requests_open
  ON public.system_manager_grant_requests (user_id)
  WHERE confirmed_at IS NULL AND cancelled_at IS NULL;
CREATE INDEX system_manager_grant_requests_user
  ON public.system_manager_grant_requests (user_id, requested_at);

CREATE FUNCTION public.system_manager_grant_requests_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.requested_at <> now() OR NEW.confirmed_at IS NOT NULL OR NEW.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'A request to make a system manager is asked for now, open.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_grant_requests_new';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.users a
    JOIN public.sessions s ON s.user_id = a.id
    WHERE a.id = NEW.requested_by AND a.system_admin AND a.disabled_at IS NULL
      AND s.stage = 'full'
      AND public.session_live(s)
      AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)
      AND s.password_at > clock_timestamp() - interval '10 minutes'
  ) THEN
    RAISE EXCEPTION 'Only an active system manager may ask to make one.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_grant_requests_by';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = NEW.user_id AND NOT u.system_admin AND u.disabled_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Only an active account that isn''t a system manager can be made one.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_grant_requests_subject';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER system_manager_grant_requests_check_new
  BEFORE INSERT ON public.system_manager_grant_requests
  FOR EACH ROW EXECUTE FUNCTION public.system_manager_grant_requests_check_new();

CREATE FUNCTION public.system_manager_grant_requests_check_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.confirmed_at IS NOT NULL OR OLD.cancelled_at IS NOT NULL
     OR NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
     OR NEW.requested_at IS DISTINCT FROM OLD.requested_at THEN
    RAISE EXCEPTION 'A request to make a system manager changes once: confirmed or cancelled.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_grant_requests_once';
  END IF;
  IF NEW.cancelled_at IS NOT NULL THEN
    IF NEW.cancelled_at <> now() OR NOT EXISTS (
      SELECT 1 FROM public.users c
      WHERE c.id = NEW.cancelled_by AND c.system_admin AND c.disabled_at IS NULL
    ) THEN
      RAISE EXCEPTION 'An active system manager cancels a request, now.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'system_manager_grant_requests_cancelled';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.confirmed_at IS NULL THEN
    RAISE EXCEPTION 'A request to make a system manager changes once: confirmed or cancelled.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_grant_requests_once';
  END IF;
  IF NEW.confirmed_at <> now() OR OLD.requested_at <= now() - interval '7 days' THEN
    RAISE EXCEPTION 'A request is confirmed now, within seven days of being asked for.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_grant_requests_expired';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id = NEW.confirmed_by FOR SHARE;
  -- As 0339's confirmer: another active system manager of a week's standing
  -- before the request (or the first account), whose set-up is an
  -- authenticator of their own, who passed a second step naming this person
  -- in this transaction from a full live session with a recent password.
  IF NOT EXISTS (
    SELECT 1
    FROM public.users a
    JOIN public.second_step_passes p ON p.user_id = a.id
    JOIN public.sessions s ON s.id = p.session_id AND s.user_id = a.id
    WHERE a.id = NEW.confirmed_by AND a.id <> OLD.requested_by
      AND a.system_admin AND a.disabled_at IS NULL
      AND (a.bootstrap OR NOT EXISTS (
        SELECT 1 FROM public.system_manager_grants g
        WHERE g.user_id = a.id AND g.granted_at > OLD.requested_at - interval '7 days'))
      AND p.purpose = 'system_manager' AND p.target_user_id = OLD.user_id
      AND p.method IN ('totp', 'recovery')
      AND NOT public.system_manager_on_email(a.id)
      AND EXISTS (SELECT 1 FROM public.second_factors f
                  WHERE f.user_id = a.id AND f.state = 'active' AND f.kind = 'totp')
      AND public.second_step_pass_here(p)
      AND s.stage = 'full'
      AND public.session_live(s)
      AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)
      AND s.password_at > clock_timestamp() - interval '10 minutes'
  ) THEN
    RAISE EXCEPTION 'Only another active system manager who passed a second step for this, in this transaction, may confirm it.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_grant_requests_confirmer';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.users r
    WHERE r.id = OLD.requested_by AND r.system_admin AND r.disabled_at IS NULL
  ) THEN
    RAISE EXCEPTION 'The system manager who asked no longer is one.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_grant_requests_asker_gone';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER system_manager_grant_requests_check_change
  BEFORE UPDATE ON public.system_manager_grant_requests
  FOR EACH ROW EXECUTE FUNCTION public.system_manager_grant_requests_check_change();

CREATE FUNCTION public.system_manager_grant_requests_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Requests to make a system manager are never deleted.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'system_manager_grant_requests_append_only';
END
$$;

CREATE TRIGGER system_manager_grant_requests_no_delete
  BEFORE DELETE ON public.system_manager_grant_requests
  FOR EACH ROW EXECUTE FUNCTION public.system_manager_grant_requests_append_only();

CREATE TRIGGER system_manager_grant_requests_no_truncate
  BEFORE TRUNCATE ON public.system_manager_grant_requests
  FOR EACH STATEMENT EXECUTE FUNCTION public.system_manager_grant_requests_append_only();

ALTER TABLE public.system_manager_grant_requests
  ENABLE ALWAYS TRIGGER system_manager_grant_requests_check_new;
ALTER TABLE public.system_manager_grant_requests
  ENABLE ALWAYS TRIGGER system_manager_grant_requests_check_change;
ALTER TABLE public.system_manager_grant_requests
  ENABLE ALWAYS TRIGGER system_manager_grant_requests_no_delete;
ALTER TABLE public.system_manager_grant_requests
  ENABLE ALWAYS TRIGGER system_manager_grant_requests_no_truncate;

-- 0321's grant check, with S-290's second system manager (marked).
CREATE OR REPLACE FUNCTION public.system_manager_grants_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  -- S-290: one grant at a time, so "the only active system manager" is read
  -- after every grant before this one has committed.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('oculus.system_manager_grants'));
  IF NEW.granted_at <> now() THEN
    RAISE EXCEPTION 'A system manager is made now.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_grants_now';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = NEW.user_id AND NOT u.system_admin AND u.disabled_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Only an active account that isn''t a system manager can be made one.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_grants_subject';
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id = NEW.granted_by FOR SHARE;
  IF NOT EXISTS (
    SELECT 1
    FROM public.users a
    JOIN public.second_step_passes p ON p.user_id = a.id
    JOIN public.sessions s ON s.id = p.session_id AND s.user_id = a.id
    WHERE a.id = NEW.granted_by AND a.system_admin AND a.disabled_at IS NULL
      AND p.purpose = 'system_manager' AND p.target_user_id = NEW.user_id
      AND p.method IN ('totp', 'recovery')
      AND NOT public.system_manager_on_email(a.id)
      AND EXISTS (SELECT 1 FROM public.second_factors f
                  WHERE f.user_id = a.id AND f.state = 'active' AND f.kind = 'totp')
      AND public.second_step_pass_here(p)
      AND s.stage = 'full'
      AND public.session_live(s)
      AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)
      AND s.password_at > clock_timestamp() - interval '10 minutes'
  ) THEN
    RAISE EXCEPTION 'Only an active system manager who passed a second step for this, in this transaction, may make another.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_grants_by';
  END IF;
  -- S-290: while another active system manager than the maker exists, the
  -- maker confirms, in this transaction, an open request to make this
  -- person one that a different system manager asked for (its own check,
  -- above, holds who may confirm).
  IF EXISTS (
       SELECT 1 FROM public.users o
       WHERE o.system_admin AND o.disabled_at IS NULL AND o.id <> NEW.granted_by)
     AND NOT EXISTS (
       SELECT 1 FROM public.system_manager_grant_requests r
       WHERE r.user_id = NEW.user_id AND r.confirmed_by = NEW.granted_by
         AND r.requested_by <> NEW.granted_by AND r.confirmed_at = now()) THEN
    RAISE EXCEPTION 'While there is another system manager, one asks and another confirms making a system manager.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_grants_second';
  END IF;
  RETURN NEW;
END
$$;

ALTER TABLE public.people_events DROP CONSTRAINT people_events_kind_known;
ALTER TABLE public.people_events ADD CONSTRAINT people_events_kind_known
  CHECK (kind IN ('invited', 'account_disabled', 'account_enabled', 'role_granted',
                  'role_revoked', 'second_factor_reset', 'password_reset_sent',
                  'sessions_ended', 'system_manager_made',
                  'system_manager_removal_asked', 'system_manager_removal_cancelled',
                  'system_manager_demoted',
                  'system_manager_grant_asked', 'system_manager_grant_cancelled'));
