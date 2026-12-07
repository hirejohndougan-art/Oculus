-- More than one system manager (T-150a, D-301).
--
-- Until now the install's first account was its only system manager:
-- users.system_admin had to equal users.bootstrap (0009's CHECK) and could
-- never change (zzzz_users_keep_identity). From here a system manager makes
-- another, and the database backs that up for every writer, in replica mode
-- too (D-067):
--
--   system_manager_grants   one row per making: who was made, by whom, when.
--                           Append-only. Its insert is refused unless the
--                           maker is an active system manager other than the
--                           person made, whose set-up in use is an
--                           authenticator of their own (not one from a move,
--                           not email: the writer can pass those, D-215), who
--                           passed a second step for making this person, in
--                           this transaction (a pass of the new purpose
--                           `system_manager`, by that authenticator's code or
--                           a recovery code, from a full live session whose
--                           password was given in the last ten minutes), and
--                           the person made is an active account that isn't
--                           one yet:
--                           system_manager_grants_by, _subject.
--   users.system_admin      may turn on only in the transaction that inserted
--                           such a row for that person, and never turns off
--                           (removing one is T-150b's, with a second system
--                           manager's confirmation): users_system_admin_made,
--                           users_system_admin_kept. Turning it on ends the
--                           person's sessions (0010's trigger), so their next
--                           session is a system manager's from its start.
--   people_events           gains the kind 'system_manager_made' for the
--                           organization's audit trail.
--
-- The last-system-manager guard (0020, users_last_system_admin) stays as it
-- is: the last active system manager can't be disabled.

DO $$
DECLARE
  name text;
BEGIN
  SELECT c.conname INTO name
  FROM pg_catalog.pg_constraint c
  WHERE c.conrelid = 'public.users'::regclass AND c.contype = 'c'
    AND pg_catalog.pg_get_constraintdef(c.oid) = 'CHECK ((system_admin = bootstrap))';
  IF name IS NULL THEN
    RAISE EXCEPTION 'users'' system_admin = bootstrap check was not found';
  END IF;
  EXECUTE pg_catalog.format('ALTER TABLE public.users DROP CONSTRAINT %I', name);
END
$$;

-- The bootstrap account is still a system manager when it is made.
ALTER TABLE public.users
  ADD CONSTRAINT users_bootstrap_system_admin CHECK (NOT bootstrap OR system_admin);

DROP TRIGGER zzzz_users_keep_identity ON public.users;
CREATE TRIGGER zzzz_users_keep_identity BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.catalog_keep_identity(
    'id', 'email', 'bootstrap', 'created_by_invitation', 'created_at');
ALTER TABLE public.users ENABLE ALWAYS TRIGGER zzzz_users_keep_identity;

CREATE TABLE public.system_manager_grants (
  id uuid PRIMARY KEY
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  user_id uuid NOT NULL REFERENCES public.users (id),
  granted_by uuid NOT NULL REFERENCES public.users (id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id <> granted_by)
);

CREATE INDEX system_manager_grants_user ON public.system_manager_grants (user_id, granted_at);

CREATE FUNCTION public.system_manager_grants_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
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
  -- The maker's row FOR SHARE (a disabling waits); the person's is held
  -- FOR NO KEY UPDATE by the caller before this, as the flag is set next.
  PERFORM 1 FROM public.users u WHERE u.id = NEW.granted_by FOR SHARE;
  IF NOT EXISTS (
    SELECT 1
    FROM public.users a
    JOIN public.second_step_passes p ON p.user_id = a.id
    JOIN public.sessions s ON s.id = p.session_id AND s.user_id = a.id
    WHERE a.id = NEW.granted_by AND a.system_admin AND a.disabled_at IS NULL
      AND p.purpose = 'system_manager' AND p.target_user_id = NEW.user_id
      -- An authenticator's code or a recovery code (never a desktop pass),
      -- from a maker whose set-up is an authenticator of their own: the
      -- writer can pass a second step for someone on email (D-215), and
      -- mint recovery codes under it, so a maker on email proves nothing.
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
  RETURN NEW;
END
$$;

CREATE TRIGGER system_manager_grants_check_new
  BEFORE INSERT ON public.system_manager_grants
  FOR EACH ROW EXECUTE FUNCTION public.system_manager_grants_check_new();

CREATE FUNCTION public.system_manager_grants_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Who was made a system manager is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'system_manager_grants_append_only';
END
$$;

CREATE TRIGGER system_manager_grants_append_only
  BEFORE UPDATE OR DELETE ON public.system_manager_grants
  FOR EACH ROW EXECUTE FUNCTION public.system_manager_grants_append_only();

CREATE TRIGGER system_manager_grants_no_truncate
  BEFORE TRUNCATE ON public.system_manager_grants
  FOR EACH STATEMENT EXECUTE FUNCTION public.system_manager_grants_append_only();

ALTER TABLE public.system_manager_grants ENABLE ALWAYS TRIGGER system_manager_grants_check_new;
ALTER TABLE public.system_manager_grants ENABLE ALWAYS TRIGGER system_manager_grants_append_only;
ALTER TABLE public.system_manager_grants ENABLE ALWAYS TRIGGER system_manager_grants_no_truncate;

CREATE FUNCTION public.users_system_admin_change() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.system_admin IS NOT DISTINCT FROM OLD.system_admin THEN
    RETURN NEW;
  END IF;
  IF NOT NEW.system_admin THEN
    RAISE EXCEPTION 'A system manager stays one.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'users_system_admin_kept';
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

-- Every update, not only one naming the column: a column-list trigger
-- misses a change another trigger makes to NEW.system_admin.
CREATE TRIGGER users_system_admin_change
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.users_system_admin_change();

ALTER TABLE public.users ENABLE ALWAYS TRIGGER users_system_admin_change;

-- A new account is never made a system manager at birth: only the
-- bootstrap account is one when it is made (users_bootstrap_system_admin
-- holds bootstrap → system_admin; this holds system_admin → bootstrap at
-- insert, as the dropped CHECK did).

CREATE FUNCTION public.users_system_admin_at_birth() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.system_admin AND NOT NEW.bootstrap THEN
    RAISE EXCEPTION 'Only the first account is made a system manager when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'users_system_admin_made';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER users_system_admin_at_birth
  BEFORE INSERT ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.users_system_admin_at_birth();

ALTER TABLE public.users ENABLE ALWAYS TRIGGER users_system_admin_at_birth;

ALTER TABLE public.people_events DROP CONSTRAINT people_events_kind_known;
ALTER TABLE public.people_events ADD CONSTRAINT people_events_kind_known
  CHECK (kind IN ('invited', 'account_disabled', 'account_enabled', 'role_granted',
                  'role_revoked', 'second_factor_reset', 'password_reset_sent',
                  'sessions_ended', 'system_manager_made'));

-- A second step for making a system manager (T-150a): the pass purpose
-- `system_manager`, which names the person made, as `admin_reset` names the
-- person reset. Only an authenticator or recovery code passes it (no
-- emailed code has this purpose).
DO $$
DECLARE
  name text;
BEGIN
  SELECT c.conname INTO name
  FROM pg_catalog.pg_constraint c
  WHERE c.conrelid = 'public.second_step_passes'::regclass AND c.contype = 'c'
    AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%target_user_id IS NOT NULL%';
  IF name IS NULL THEN
    RAISE EXCEPTION 'second_step_passes'' target check was not found';
  END IF;
  EXECUTE pg_catalog.format('ALTER TABLE public.second_step_passes DROP CONSTRAINT %I', name);
END
$$;
ALTER TABLE public.second_step_passes ADD CONSTRAINT second_step_passes_target_check
  CHECK ((purpose IN ('admin_reset', 'system_manager')) = (target_user_id IS NOT NULL));
ALTER TABLE public.second_step_passes DROP CONSTRAINT second_step_passes_purpose_check;
ALTER TABLE public.second_step_passes ADD CONSTRAINT second_step_passes_purpose_check
  CHECK (purpose IN ('sign_in', 'reauth', 'recovery_codes', 'admin_reset', 'move',
                     'system_manager'));

-- S-165's option B (T-150c, John 2026-12-02), for every writer and in
-- replica mode, beside 0268's pass guard. A system manager is "on email"
-- while their set-up in use came from email: an email factor, or an
-- authenticator from a move (0268's `replaces`). While another active
-- system manager is not on email (so someone can reset them), a system
-- manager on email passes no second step to reset anyone's authenticator,
-- to reset any system manager's two-step (themselves included: their next
-- set-up would no longer be "on email"), or to make a system manager, by
-- any method, recovery codes included (a system manager "isn't on email"
-- here when their set-up in use is an authenticator of their own, not one
-- from a move):
-- second_step_passes_reset_by_email_manager. With no such other system
-- manager (one alone, or every one on email) option A holds, as built.
CREATE FUNCTION public.system_manager_on_email(u uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.second_factors m
    WHERE m.user_id = u AND m.state = 'active' AND (m.kind = 'email' OR m.replaces IS NOT NULL))
$$;

CREATE FUNCTION public.system_manager_restricted(u uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT public.system_manager_on_email(u) AND EXISTS (
    SELECT 1 FROM public.users o
    WHERE o.system_admin AND o.disabled_at IS NULL AND o.id <> u
      AND EXISTS (SELECT 1 FROM public.second_factors f
                  WHERE f.user_id = o.id AND f.state = 'active' AND f.kind = 'totp'
                    AND f.replaces IS NULL))
$$;

CREATE FUNCTION public.second_step_passes_check_reset_manager() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.purpose IN ('admin_reset', 'system_manager')
     AND public.system_manager_restricted(NEW.user_id)
     AND (NEW.purpose = 'system_manager'
          OR EXISTS (SELECT 1 FROM public.users v
                     WHERE v.id = NEW.target_user_id AND v.system_admin)
          OR EXISTS (
            SELECT 1 FROM public.second_factors t
            WHERE t.user_id = NEW.target_user_id AND t.kind = 'totp' AND t.state <> 'revoked'
              AND NOT (t.state = 'pending' AND t.replaces IS NOT NULL))) THEN
    RAISE EXCEPTION 'A system manager on email leaves this to a system manager who isn''t.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'second_step_passes_reset_by_email_manager';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER second_step_passes_check_reset_manager
  BEFORE INSERT ON public.second_step_passes
  FOR EACH ROW EXECUTE FUNCTION public.second_step_passes_check_reset_manager();

ALTER TABLE public.second_step_passes ENABLE ALWAYS TRIGGER second_step_passes_check_reset_manager;
