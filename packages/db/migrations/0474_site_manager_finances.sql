-- Site managers hold the Finances permissions on their sites (S-302, D-462;
-- John's answer to S-302, 2026-12-07: option C). Builds on 0340 (the
-- permissions and the grant guard) and 0354 (role_permissions with the
-- researcher permissions).
--
-- role_permissions(): the built-in site manager now holds finances.view and
-- finances.edit, as core's ROLE_PERMISSIONS says. No other built-in role
-- does.
--
-- role_assignments_check_grant(): a site manager of the site (the built-in
-- role, unscoped, on that site or every site) may now grant a custom role
-- holding a Finances permission there, as any other role below site
-- manager. Someone whose site.people comes from a custom role still never
-- does (core's mayManageRole says the same). The rest is 0340's, unchanged;
-- it fires in replica mode too (D-067).

CREATE OR REPLACE FUNCTION public.role_permissions(org uuid, role_key text) RETURNS text[]
LANGUAGE sql
STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE role_key
    WHEN 'site_manager' THEN ARRAY['records.view', 'records.create', 'records.edit',
                                   'records.delete', 'records.history', 'records.publish',
                                   'media.attach', 'donors.view', 'donors.edit',
                                   'finances.view', 'finances.edit',
                                   'researchers.view', 'researchers.edit',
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
      -- A site manager of the site grants any role below site manager, a
      -- Finances role included (S-302, D-462).
      allowed := true;
    ELSE
      -- A custom role's permissions, settled until COMMIT.
      PERFORM 1 FROM public.custom_roles c
      WHERE c.organization_id = NEW.organization_id AND c.key = NEW.role
      FOR SHARE;
      granted := public.role_permissions(NEW.organization_id, NEW.role);
      allowed := granted IS NOT NULL
        AND NOT 'site.people' = ANY (granted)
        -- Never a role holding a Finances permission through a custom
        -- role's site.people (0340, D-338).
        AND NOT granted && ARRAY['finances.view', 'finances.edit']::text[]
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
