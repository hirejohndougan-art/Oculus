-- Custom roles that manage people (S-067, D-194; core: permissions.ts
-- `mayManageRole`, service admin.ts `mayManage`).
--
-- custom_roles: a role may now hold site.people too (D-036 lists "manage
-- people" among a custom role's permissions, with a confirmation).
--
-- role_assignments: 0018's guard knew one role holding site.people, the
-- built-in site manager. It now knows every role that holds it, built in or
-- the organization's own (public.role_permissions), and what such a role's
-- holder may grant: the granter is an active user who is a system manager,
-- or who holds site.people for the whole of the grant's site (a grant
-- without a scope, on that site or on every site) and either
--   - holds the built-in site manager's role there: any role but a site
--     manager's, as before; or
--   - holds site.people only through custom roles: a role that doesn't
--     hold site.people itself, every permission of which one of the
--     granter's whole-site grants there holds (no role hands out more than
--     its holder has).
-- The granted role, when it is a custom one, is locked FOR SHARE here (0143's
-- trigger locks it FOR KEY SHARE): a change of its permissions, which locks
-- it FOR UPDATE, then waits for this grant, or this grant for the change.
-- The unit-scope check is 0018's, unchanged. Every guard trigger fires in
-- replica mode too (D-067).

ALTER TABLE public.custom_roles
  DROP CONSTRAINT custom_roles_permissions_check,
  ADD CONSTRAINT custom_roles_permissions_check
    CHECK (cardinality(permissions) >= 1
           AND array_position(permissions, NULL) IS NULL
           AND permissions <@ ARRAY['records.view', 'records.create', 'records.edit',
                                    'records.delete', 'records.history', 'records.publish',
                                    'media.attach', 'donors.view', 'donors.edit',
                                    'site.settings', 'site.people']::text[]
           -- An action on records or donors comes with seeing them (core's
           -- validateCustomRole; from 0143).
           AND (NOT permissions && ARRAY['records.create', 'records.edit', 'records.delete',
                                        'records.history', 'records.publish',
                                        'media.attach']::text[]
                OR 'records.view' = ANY (permissions))
           AND (NOT 'donors.edit' = ANY (permissions) OR 'donors.view' = ANY (permissions)));

-- What a role holds: a built-in role's permissions (core's ROLE_PERMISSIONS;
-- a test compares the two), else the organization's custom role's, else
-- NULL. STABLE: it reads custom_roles.
CREATE FUNCTION public.role_permissions(org uuid, role_key text) RETURNS text[]
LANGUAGE sql
STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE role_key
    WHEN 'site_manager' THEN ARRAY['records.view', 'records.create', 'records.edit',
                                   'records.delete', 'records.history', 'records.publish',
                                   'media.attach', 'donors.view', 'donors.edit',
                                   'site.settings', 'site.people']::text[]
    WHEN 'cataloger' THEN ARRAY['records.view', 'records.create', 'records.edit',
                                'records.history', 'media.attach']::text[]
    WHEN 'reviewer' THEN ARRAY['records.view', 'records.create', 'records.edit',
                               'records.history', 'records.publish', 'media.attach']::text[]
    WHEN 'read_only' THEN ARRAY['records.view']::text[]
    WHEN 'scanner' THEN ARRAY['records.view', 'media.attach']::text[]
    WHEN 'donor_relations' THEN ARRAY['donors.view', 'donors.edit']::text[]
    ELSE (SELECT c.permissions FROM public.custom_roles c
          WHERE c.organization_id = org AND c.key = role_key)
  END
$$;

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
  ELSIF granter_admin IS NOT NULL AND NEW.role <> 'site_manager' AND NEW.site_id IS NOT NULL THEN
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
