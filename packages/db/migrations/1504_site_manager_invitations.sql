-- Site managers invite people to their own sites (S-3330, D-1504; amends
-- D-019, D-068, D-072 and D-084; John, 2026-12-29). On 0009 (invitations),
-- 0702 (the role one carries) and 0018/0474 (who may grant what).
--
-- A site manager (the built-in role, unscoped, on that site or every site)
-- may invite with one role below site manager on one site they manage. The
-- database holds every writer to it:
--   invitations_invited_by_admin   the inviter is an active system manager,
--                                  or an active site manager here
--   invitation_roles_given_by      a site manager's invitation carries a role
--                                  they may give, on a site they manage
--   invitations_role_required      a site manager's invitation carries one at
--                                  all (checked at COMMIT: the role follows)
--   invitations_revoked_by_admin   withdrawn by its inviter, a system
--                                  manager, or a site manager of the site its
--                                  role is on; an expired one by whoever
--                                  replaces it
-- `by_site_manager` says which kind it was, kept as it was made: when the role
-- of a site manager's invitation can't be given any more (they left, or the
-- site did), nobody joins by it (db accounts.ts).
-- people_events gains 'invitation_withdrawn', shaped as 'invited'.

ALTER TABLE public.invitations ADD COLUMN by_site_manager boolean NOT NULL DEFAULT false;

-- Whether a person is an active site manager of the site (NULL: of any site)
-- in the organization, and still a member of it.
CREATE FUNCTION public.is_site_manager(org uuid, person uuid, site uuid) RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.role_assignments g
    JOIN public.organization_members m
      ON m.organization_id = g.organization_id AND m.user_id = g.user_id
    JOIN public.users u ON u.id = g.user_id
    WHERE g.organization_id = org AND g.user_id = person AND u.disabled_at IS NULL
      AND g.role = 'site_manager' AND g.scope_record_id IS NULL
      AND (site IS NULL OR g.site_id IS NULL OR g.site_id = site))
$$;

CREATE FUNCTION public.is_active_system_admin(person uuid) RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.users u
                 WHERE u.id = person AND u.system_admin AND u.disabled_at IS NULL)
$$;

CREATE OR REPLACE FUNCTION public.invitations_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.accepted_at IS NOT NULL OR NEW.accepted_by IS NOT NULL
     OR NEW.revoked_at IS NOT NULL OR NEW.revoked_by IS NOT NULL THEN
    RAISE EXCEPTION 'A new invitation is pending.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitations_new_pending';
  END IF;
  IF NOT (NEW.created_at >= now() AND NEW.created_at <= clock_timestamp()) THEN
    RAISE EXCEPTION 'A new invitation is made now.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitations_new_now';
  END IF;
  NEW.by_site_manager := NOT public.is_active_system_admin(NEW.invited_by);
  IF NEW.by_site_manager AND NOT (public.is_site_manager(NEW.organization_id, NEW.invited_by, NULL)) THEN
    RAISE EXCEPTION 'Only an active system admin or a site manager invites.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitations_invited_by_admin';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.invitations_settle_once() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF OLD.accepted_at IS NOT NULL OR OLD.revoked_at IS NOT NULL
     OR NEW.by_site_manager <> OLD.by_site_manager THEN
    RAISE EXCEPTION 'An accepted or revoked invitation can''t change.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitations_settled';
  END IF;
  IF NEW.accepted_at IS NOT NULL AND OLD.expires_at <= statement_timestamp() THEN
    RAISE EXCEPTION 'An expired invitation can''t be accepted.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitations_expired';
  END IF;
  -- Settled now, by the clock: never back- or forward-dated.
  IF (NEW.accepted_at IS NOT NULL AND NOT (NEW.accepted_at >= now() AND NEW.accepted_at <= clock_timestamp()))
     OR (NEW.revoked_at IS NOT NULL AND NOT (NEW.revoked_at >= now() AND NEW.revoked_at <= clock_timestamp())) THEN
    RAISE EXCEPTION 'An invitation is accepted or revoked at the time it happens.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitations_settled_now';
  END IF;
  -- Its own inviter always (createInvitation withdraws one it couldn't send,
  -- even if the inviter was disabled meanwhile).
  IF NEW.revoked_at IS NOT NULL AND NEW.revoked_by IS DISTINCT FROM OLD.invited_by
     AND NOT public.is_active_system_admin(NEW.revoked_by)
     AND NOT EXISTS (
       SELECT 1 FROM public.invitation_roles r
       WHERE r.organization_id = OLD.organization_id AND r.invitation_id = OLD.id
         AND r.site_id IS NOT NULL AND r.role <> 'site_manager'
         AND public.is_site_manager(OLD.organization_id, NEW.revoked_by, r.site_id))
     AND NOT (OLD.expires_at <= statement_timestamp()
              AND public.is_site_manager(OLD.organization_id, NEW.revoked_by, NULL)) THEN
    RAISE EXCEPTION 'Only an active system admin or a manager of its site revokes an invitation.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitations_revoked_by_admin';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.invitation_roles_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  inviter uuid;
  manager boolean;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'The role an invitation gives never changes.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitation_roles_fixed';
  END IF;
  SELECT i.invited_by, i.by_site_manager INTO inviter, manager FROM public.invitations i
  WHERE i.organization_id = NEW.organization_id AND i.id = NEW.invitation_id
    AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.created_at >= now();
  IF inviter IS NULL THEN
    RAISE EXCEPTION 'A role is given to an invitation as it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitation_roles_new';
  END IF;
  IF public.role_permissions(NEW.organization_id, NEW.role) IS NULL THEN
    RAISE EXCEPTION 'There is no such role in this organization.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitation_roles_known';
  END IF;
  IF manager AND (NEW.role = 'site_manager' OR NEW.site_id IS NULL
          OR NOT public.is_site_manager(NEW.organization_id, inviter, NEW.site_id)) THEN
    RAISE EXCEPTION 'The inviter may not give this role here.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitation_roles_given_by';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION public.invitations_role_required() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.by_site_manager AND NOT EXISTS (
    SELECT 1 FROM public.invitation_roles r
    WHERE r.organization_id = NEW.organization_id AND r.invitation_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'A site manager''s invitation carries a role on their site.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'invitations_role_required';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER invitations_role_required AFTER INSERT ON public.invitations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.invitations_role_required();
ALTER TABLE public.invitations ENABLE ALWAYS TRIGGER invitations_role_required;

ALTER TABLE public.people_events DROP CONSTRAINT people_events_kind_known;
ALTER TABLE public.people_events ADD CONSTRAINT people_events_kind_known
  CHECK (kind IN ('invited', 'account_disabled', 'account_enabled', 'role_granted',
                  'role_revoked', 'second_factor_reset', 'password_reset_sent',
                  'sessions_ended', 'system_manager_made',
                  'system_manager_removal_asked', 'system_manager_removal_cancelled',
                  'system_manager_demoted',
                  'system_manager_grant_asked', 'system_manager_grant_cancelled',
                  'provider_account_untied', 'invitation_withdrawn'));
ALTER TABLE public.people_events DROP CONSTRAINT people_events_shape;
ALTER TABLE public.people_events ADD CONSTRAINT people_events_shape CHECK (
  CASE
    WHEN kind IN ('invited', 'invitation_withdrawn')
      THEN invitation_id IS NOT NULL AND role IS NULL AND site_id IS NULL
           AND scope_record_id IS NULL
    WHEN kind IN ('role_granted', 'role_revoked')
      THEN subject_id IS NOT NULL AND role IS NOT NULL AND invitation_id IS NULL
    ELSE subject_id IS NOT NULL AND role IS NULL AND site_id IS NULL AND scope_record_id IS NULL
         AND invitation_id IS NULL
  END);
