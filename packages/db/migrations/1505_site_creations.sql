-- Site managers make sites (S-3340, D-1505; John, 2026-12-29: without
-- approval, and whoever makes one becomes its site manager; amends D-019,
-- D-025 and D-072). On 0013 (sites, roles), 0474 (who may grant what) and
-- 1504 (is_site_manager).
--
-- site_creations: who made a site, written in the transaction that makes it,
-- by an active system manager or a site manager of the organization, and
-- never changed. Sites from before it have no row.
--
-- role_assignments_check_grant(): besides everything it allowed (0474's,
-- unchanged), the maker of a site may be made its site manager by
-- themselves, in that same transaction and never later: nobody appoints
-- themselves to a site they didn't just make, or again once they were removed.
--
-- STAFF ONLY. Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.site_creations (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE FUNCTION public.site_creations_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Who made a site never changes.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_creations_fixed';
  END IF;
  IF NEW.created_at <> now() OR NOT EXISTS (
    SELECT 1 FROM public.sites s
    WHERE s.organization_id = NEW.organization_id AND s.id = NEW.site_id AND s.created_at = now()
  ) THEN
    RAISE EXCEPTION 'Who made a site is written as it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_creations_now';
  END IF;
  IF NOT (public.is_active_system_admin(NEW.created_by)
          OR public.is_site_manager(NEW.organization_id, NEW.created_by, NULL)) THEN
    RAISE EXCEPTION 'Only a system manager or a site manager makes a site.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_creations_by_manager';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_creations_check BEFORE INSERT OR UPDATE OR DELETE ON public.site_creations
  FOR EACH ROW EXECUTE FUNCTION public.site_creations_check();
ALTER TABLE public.site_creations ENABLE ALWAYS TRIGGER site_creations_check;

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
  ELSIF granter_admin IS NOT NULL AND NEW.role = 'site_manager' AND NEW.site_id IS NOT NULL
        AND NEW.scope_record_id IS NULL AND NEW.user_id = NEW.granted_by AND EXISTS (
          SELECT 1 FROM public.site_creations c
          WHERE c.organization_id = NEW.organization_id AND c.site_id = NEW.site_id
            AND c.created_by = NEW.granted_by AND c.created_at = now()) THEN
    -- Whoever made the site becomes its site manager, as it is made (S-3340).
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
