-- The researcher permissions (T-198a, D-344; core: permissions.ts).
-- Numbered 0354 (built as 0341): above main's highest and every number reserved in
-- SPRINT.md when it was claimed.
--
-- researchers.view and researchers.edit: the reading room's register of
-- researchers and their visits (0355), private data about real people.
-- Catalog permissions, as donors.view and donors.edit are: held for the
-- whole catalog of a site, they reach that site's researchers. A custom
-- role may hold them (editing comes with seeing); the built-in site
-- manager holds them, as it holds every catalog permission. No other
-- built-in role does. Only the list of allowed keys (0340's, with these
-- two) and role_permissions() change; existing roles and grants are
-- untouched. 0340's grant guard is unchanged: the Finances rules stay.

ALTER TABLE public.custom_roles
  DROP CONSTRAINT custom_roles_permissions_check,
  ADD CONSTRAINT custom_roles_permissions_check
    CHECK (cardinality(permissions) >= 1
           AND array_position(permissions, NULL) IS NULL
           AND permissions <@ ARRAY['records.view', 'records.create', 'records.edit',
                                    'records.delete', 'records.history', 'records.publish',
                                    'media.attach', 'donors.view', 'donors.edit',
                                    'finances.view', 'finances.edit',
                                    'researchers.view', 'researchers.edit',
                                    'site.settings', 'site.people']::text[]
           -- An action on records, donors, money or researchers comes with
           -- seeing them (core's validateCustomRole; from 0143, 0202 and 0340).
           AND (NOT permissions && ARRAY['records.create', 'records.edit', 'records.delete',
                                        'records.history', 'records.publish',
                                        'media.attach']::text[]
                OR 'records.view' = ANY (permissions))
           AND (NOT permissions && ARRAY['donors.edit', 'finances.view',
                                        'finances.edit']::text[]
                OR 'donors.view' = ANY (permissions))
           AND (NOT 'finances.edit' = ANY (permissions)
                OR 'finances.view' = ANY (permissions))
           AND (NOT 'researchers.edit' = ANY (permissions)
                OR 'researchers.view' = ANY (permissions)));

-- As 0202's (0340 left it unchanged), with the site manager holding the
-- researcher permissions.
CREATE OR REPLACE FUNCTION public.role_permissions(org uuid, role_key text) RETURNS text[]
LANGUAGE sql
STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE role_key
    WHEN 'site_manager' THEN ARRAY['records.view', 'records.create', 'records.edit',
                                   'records.delete', 'records.history', 'records.publish',
                                   'media.attach', 'donors.view', 'donors.edit',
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
