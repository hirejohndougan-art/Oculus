-- Removing a system manager needs a second system manager (T-150b, D-330; built
-- as 0329, renumbered 0338 at the merge: main reached 0334 and 0333 to 0337 are reserved;
-- Q-9, John 2026-11-24: "disabling it must need a second system manager to
-- go through a confirming step"; E3).
--
-- system_manager_removals: one system manager asks for another (or for
-- themselves) to be demoted (no longer a system manager) or disabled; a
-- different active system manager confirms it, with a code from their own
-- authenticator app or a recovery code passed for it in the same
-- transaction (the pass purpose `system_manager`, naming the person, as
-- 0321's grants; its option B guard applies unchanged), and that
-- transaction makes the change. Or it is cancelled. Kept for the record:
-- never deleted, and each row changes once.
--
-- For every writer, in replica mode too:
--   users.system_admin  turns off only in the transaction that confirmed a
--                       demotion or disabling of that person (a disabled
--                       system manager is also demoted, but for the first
--                       account) (users_system_admin_kept),
--                       never for the last active system manager
--                       (users_last_system_admin_demoted), and never for
--                       the first account (0321's users_bootstrap_system_admin).
--   users.disabled_at   is set on a system manager only in the transaction
--                       that confirmed disabling them
--                       (users_system_admin_disabled); 0020's guard for the
--                       last active one stays.
-- A request is open for seven days.

CREATE TABLE public.system_manager_removals (
  id uuid PRIMARY KEY
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  user_id uuid NOT NULL REFERENCES public.users (id),
  action text NOT NULL CHECK (action IN ('demote', 'disable')),
  requested_by uuid NOT NULL REFERENCES public.users (id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  confirmed_by uuid REFERENCES public.users (id),
  confirmed_at timestamptz,
  cancelled_by uuid REFERENCES public.users (id),
  cancelled_at timestamptz,
  CHECK ((confirmed_by IS NULL) = (confirmed_at IS NULL)),
  CHECK ((cancelled_by IS NULL) = (cancelled_at IS NULL)),
  CHECK (confirmed_at IS NULL OR cancelled_at IS NULL),
  CHECK (confirmed_by IS NULL OR confirmed_by <> requested_by),
  -- The person asked about can't cancel a request someone else made (the
  -- review: they could cancel every one, forever).
  CHECK (cancelled_by IS NULL OR cancelled_by <> user_id OR cancelled_by = requested_by)
);

-- One open request per person and action.
CREATE UNIQUE INDEX system_manager_removals_open
  ON public.system_manager_removals (user_id, action)
  WHERE confirmed_at IS NULL AND cancelled_at IS NULL;
CREATE INDEX system_manager_removals_user ON public.system_manager_removals (user_id, requested_at);

CREATE FUNCTION public.system_manager_removals_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.requested_at <> now() OR NEW.confirmed_at IS NOT NULL OR NEW.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'A removal is asked for now, open.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_removals_new';
  END IF;
  -- An active system manager with a full live session whose password was
  -- given in the last ten minutes (the review: the database checked only
  -- that the name was a system manager's).
  IF NOT EXISTS (
    SELECT 1 FROM public.users a
    JOIN public.sessions s ON s.user_id = a.id
    WHERE a.id = NEW.requested_by AND a.system_admin AND a.disabled_at IS NULL
      AND s.stage = 'full'
      AND public.session_live(s)
      AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)
      AND s.password_at > clock_timestamp() - interval '10 minutes'
  ) THEN
    RAISE EXCEPTION 'Only an active system manager may ask to remove one.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_removals_by';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = NEW.user_id AND u.system_admin
      AND (NEW.action = 'demote' OR u.disabled_at IS NULL)
      AND NOT (NEW.action = 'demote' AND u.bootstrap)
  ) THEN
    RAISE EXCEPTION 'Only a system manager can be removed (the first account is never demoted, and a disabled one is not disabled again).'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_removals_subject';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER system_manager_removals_check_new
  BEFORE INSERT ON public.system_manager_removals
  FOR EACH ROW EXECUTE FUNCTION public.system_manager_removals_check_new();

CREATE FUNCTION public.system_manager_removals_check_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.confirmed_at IS NOT NULL OR OLD.cancelled_at IS NOT NULL
     OR NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.action IS DISTINCT FROM OLD.action
     OR NEW.requested_by IS DISTINCT FROM OLD.requested_by
     OR NEW.requested_at IS DISTINCT FROM OLD.requested_at THEN
    RAISE EXCEPTION 'A removal changes once: confirmed or cancelled.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_removals_once';
  END IF;
  IF NEW.cancelled_at IS NOT NULL THEN
    IF NEW.cancelled_at <> now() OR NOT EXISTS (
      SELECT 1 FROM public.users c
      WHERE c.id = NEW.cancelled_by AND c.system_admin AND c.disabled_at IS NULL
    ) THEN
      RAISE EXCEPTION 'An active system manager cancels a removal, now.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'system_manager_removals_cancelled';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.confirmed_at IS NULL THEN
    RAISE EXCEPTION 'A removal changes once: confirmed or cancelled.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_removals_once';
  END IF;
  IF NEW.confirmed_at <> now() OR OLD.requested_at <= now() - interval '7 days' THEN
    RAISE EXCEPTION 'A removal is confirmed now, within seven days of being asked for.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_removals_expired';
  END IF;
  -- The confirmer's row FOR SHARE (a disabling of them waits); the
  -- person's is held FOR NO KEY UPDATE by the caller, as it changes next.
  PERFORM 1 FROM public.users u WHERE u.id = NEW.confirmed_by FOR SHARE;
  -- As 0321's grant check: a second system manager, active, whose set-up
  -- is an authenticator of their own, passed a second step for this person
  -- in this transaction (an app's code or a recovery code, never a desktop
  -- pass) from a full live session whose password was given in the last
  -- ten minutes.
  IF NOT EXISTS (
    SELECT 1
    FROM public.users a
    JOIN public.second_step_passes p ON p.user_id = a.id
    JOIN public.sessions s ON s.id = p.session_id AND s.user_id = a.id
    WHERE a.id = NEW.confirmed_by AND a.id <> OLD.requested_by
      AND a.system_admin AND a.disabled_at IS NULL
      -- A system manager for seven days before the request was made (or the
      -- first account): one system manager can't make an account of their
      -- own one and have it confirm (the review's first finding).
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
    RAISE EXCEPTION 'Only another active system manager who passed a second step for this, in this transaction, may confirm a removal.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_removals_confirmer';
  END IF;
  -- The one who asked is still an active system manager.
  IF NOT EXISTS (
    SELECT 1 FROM public.users r
    WHERE r.id = OLD.requested_by AND r.system_admin AND r.disabled_at IS NULL
  ) THEN
    RAISE EXCEPTION 'The system manager who asked no longer is one.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_removals_asker_gone';
  END IF;
  -- One confirmation per person per transaction: a pass confirms one request.
  IF EXISTS (
    SELECT 1 FROM public.system_manager_removals o
    WHERE o.user_id = OLD.user_id AND o.id <> OLD.id AND o.confirmed_at = now()
  ) THEN
    RAISE EXCEPTION 'One second step confirms one request.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'system_manager_removals_one_pass';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER system_manager_removals_check_change
  BEFORE UPDATE ON public.system_manager_removals
  FOR EACH ROW EXECUTE FUNCTION public.system_manager_removals_check_change();

CREATE FUNCTION public.system_manager_removals_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Removals of system managers are never deleted.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'system_manager_removals_append_only';
END
$$;

CREATE TRIGGER system_manager_removals_no_delete
  BEFORE DELETE ON public.system_manager_removals
  FOR EACH ROW EXECUTE FUNCTION public.system_manager_removals_append_only();

CREATE TRIGGER system_manager_removals_no_truncate
  BEFORE TRUNCATE ON public.system_manager_removals
  FOR EACH STATEMENT EXECUTE FUNCTION public.system_manager_removals_append_only();

ALTER TABLE public.system_manager_removals ENABLE ALWAYS TRIGGER system_manager_removals_check_new;
ALTER TABLE public.system_manager_removals ENABLE ALWAYS TRIGGER system_manager_removals_check_change;
ALTER TABLE public.system_manager_removals ENABLE ALWAYS TRIGGER system_manager_removals_no_delete;
ALTER TABLE public.system_manager_removals ENABLE ALWAYS TRIGGER system_manager_removals_no_truncate;

-- The flag: on only through a grant made now (0321, unchanged); off only
-- through a demotion confirmed now, never for the last active system
-- manager.
CREATE OR REPLACE FUNCTION public.users_system_admin_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.system_admin IS NOT DISTINCT FROM OLD.system_admin THEN
    RETURN NEW;
  END IF;
  IF NOT NEW.system_admin THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.system_manager_removals r
      WHERE r.user_id = NEW.id AND r.confirmed_at = now()
    ) THEN
      RAISE EXCEPTION 'A system manager stays one unless another confirms the change.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'users_system_admin_kept';
    END IF;
    IF OLD.disabled_at IS NULL THEN
      PERFORM 1 FROM public.users u
      WHERE u.system_admin AND u.disabled_at IS NULL AND u.id <> OLD.id
      ORDER BY u.id
      FOR NO KEY UPDATE;
      IF NOT EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.system_admin AND u.disabled_at IS NULL AND u.id <> OLD.id
      ) THEN
        RAISE EXCEPTION 'The last active system manager stays one.'
          USING ERRCODE = 'integrity_constraint_violation',
                CONSTRAINT = 'users_last_system_admin_demoted';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  -- Made in this transaction (granted_at = now(), which the grant's own
  -- check holds to the transaction's start), by a check that has passed.
  IF NOT EXISTS (
    SELECT 1 FROM public.system_manager_grants g
    WHERE g.user_id = NEW.id AND g.granted_at = now()
  ) OR NEW.disabled_at IS NOT NULL THEN
    RAISE EXCEPTION 'A system manager is made only through a recorded grant.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'users_system_admin_made';
  END IF;
  RETURN NEW;
END
$$;

-- Disabling a system manager: only through a disabling confirmed now. Every
-- update, not only one naming the column (as 0321's trigger).
CREATE FUNCTION public.users_system_admin_disabled() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.system_admin AND OLD.disabled_at IS NULL AND NEW.disabled_at IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.system_manager_removals r
       WHERE r.user_id = NEW.id AND r.action = 'disable' AND r.confirmed_at = now()
     ) THEN
    RAISE EXCEPTION 'A system manager is disabled only when another confirms it.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'users_system_admin_disabled';
  END IF;
  -- Re-enabled only while no other system manager is active (recovering an
  -- install whose only one was disabled outside the product): otherwise one
  -- system manager, or the writer, could undo what two agreed to (the
  -- review). A confirmed disabling also demotes everyone but the first
  -- account, so this concerns the first account only.
  IF OLD.system_admin AND NEW.system_admin AND OLD.disabled_at IS NOT NULL
     AND NEW.disabled_at IS NULL
     AND EXISTS (SELECT 1 FROM public.users o
                 WHERE o.system_admin AND o.disabled_at IS NULL AND o.id <> NEW.id) THEN
    RAISE EXCEPTION 'A disabled system manager is enabled again only when no other is active.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'users_system_admin_enabled';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER users_system_admin_disabled
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.users_system_admin_disabled();

ALTER TABLE public.users ENABLE ALWAYS TRIGGER users_system_admin_disabled;

ALTER TABLE public.people_events DROP CONSTRAINT people_events_kind_known;
ALTER TABLE public.people_events ADD CONSTRAINT people_events_kind_known
  CHECK (kind IN ('invited', 'account_disabled', 'account_enabled', 'role_granted',
                  'role_revoked', 'second_factor_reset', 'password_reset_sent',
                  'sessions_ended', 'system_manager_made',
                  'system_manager_removal_asked', 'system_manager_removal_cancelled',
                  'system_manager_demoted'));
