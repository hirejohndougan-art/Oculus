-- The Finances permissions (T-142a, D-338). Built as 0332, then 0335; main
-- reached 0339 first, so it is 0340 (E1's own reservation).
-- `finances.view` (see amounts of
-- money: membership dues, gifts and pledges) and `finances.edit` (record and
-- change them), held only through a custom role, and by system managers.
--
-- custom_roles: a role may now hold them, each only with donors.view, and
-- finances.edit only with finances.view (core's validateCustomRole says the
-- same). No built-in role holds them, not even a site manager, so
-- public.role_permissions is unchanged.
--
-- role_assignments: 0202's guard, with one more rule: only a system manager
-- grants a role holding a Finances permission. A site manager's role, or a
-- custom role's site.people, never does (core's mayManageRole says the
-- same). The rest of the function is 0202's, unchanged; it fires in replica
-- mode too (D-067).

ALTER TABLE public.custom_roles
  DROP CONSTRAINT custom_roles_permissions_check,
  ADD CONSTRAINT custom_roles_permissions_check
    CHECK (cardinality(permissions) >= 1
           AND array_position(permissions, NULL) IS NULL
           AND permissions <@ ARRAY['records.view', 'records.create', 'records.edit',
                                    'records.delete', 'records.history', 'records.publish',
                                    'media.attach', 'donors.view', 'donors.edit',
                                    'finances.view', 'finances.edit',
                                    'site.settings', 'site.people']::text[]
           -- An action on records, donors or money comes with seeing them
           -- (core's validateCustomRole; from 0143 and 0202).
           AND (NOT permissions && ARRAY['records.create', 'records.edit', 'records.delete',
                                        'records.history', 'records.publish',
                                        'media.attach']::text[]
                OR 'records.view' = ANY (permissions))
           AND (NOT permissions && ARRAY['donors.edit', 'finances.view',
                                        'finances.edit']::text[]
                OR 'donors.view' = ANY (permissions))
           AND (NOT 'finances.edit' = ANY (permissions)
                OR 'finances.view' = ANY (permissions)));

CREATE OR REPLACE FUNCTION public.role_assignments_check_grant() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  granter_admin boolean;
  granted text[];
  allowed boolean := false;
BEGIN
  SELECT u.system_admin INTO granter_admin
  FROM public.users u
  WHERE u.id = NEW.granted_by AND u.disabled_at IS NULL
  FOR SHARE;
  IF granter_admin THEN
    allowed := true;
  ELSIF granter_admin IS NOT NULL AND NEW.role <> 'site_manager' AND NEW.site_id IS NOT NULL
        -- Only a system manager grants a role holding a Finances permission (0340, D-338).
        AND NOT coalesce(public.role_permissions(NEW.organization_id, NEW.role)
                         && ARRAY['finances.view', 'finances.edit']::text[], false) THEN
    IF EXISTS (
        SELECT 1
        FROM public.role_assignments g
        JOIN public.organization_members m
          ON m.organization_id = g.organization_id AND m.user_id = g.user_id
        WHERE g.organization_id = NEW.organization_id AND g.user_id = NEW.granted_by
          AND g.role = 'site_manager'
          AND g.scope_record_id IS NULL
          AND (g.site_id IS NULL OR g.site_id = NEW.site_id)) THEN
      allowed := true;
    ELSE
      -- A custom role's permissions, settled until COMMIT.
      PERFORM 1 FROM public.custom_roles c
      WHERE c.organization_id = NEW.organization_id AND c.key = NEW.role
      FOR SHARE;
      granted := public.role_permissions(NEW.organization_id, NEW.role);
      allowed := granted IS NOT NULL
        AND NOT 'site.people' = ANY (granted)
        AND EXISTS (
          SELECT 1
          FROM public.role_assignments g
          JOIN public.organization_members m
            ON m.organization_id = g.organization_id AND m.user_id = g.user_id
          WHERE g.organization_id = NEW.organization_id AND g.user_id = NEW.granted_by
            AND g.scope_record_id IS NULL
            AND (g.site_id IS NULL OR g.site_id = NEW.site_id)
            AND 'site.people' = ANY (public.role_permissions(g.organization_id, g.role)))
        AND granted <@ ARRAY(
          SELECT DISTINCT p
          FROM public.role_assignments g
          JOIN public.organization_members m
            ON m.organization_id = g.organization_id AND m.user_id = g.user_id
          CROSS JOIN LATERAL unnest(public.role_permissions(g.organization_id, g.role)) AS p
          WHERE g.organization_id = NEW.organization_id AND g.user_id = NEW.granted_by
            AND g.scope_record_id IS NULL
            AND (g.site_id IS NULL OR g.site_id = NEW.site_id));
    END IF;
  END IF;
  IF NOT allowed THEN
    RAISE EXCEPTION 'The person recorded as granting this role may not grant it here.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'role_assignments_granted_by';
  END IF;
  IF NEW.scope_record_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.records r
    WHERE r.organization_id = NEW.organization_id AND r.id = NEW.scope_record_id
      AND r.site_id IS NOT NULL
      AND (NEW.site_id IS NULL OR r.site_id = NEW.site_id)
  ) THEN
    RAISE EXCEPTION 'A role is scoped to a unit of its own site.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'role_assignments_scope_site';
  END IF;
  RETURN NEW;
END
$$;
