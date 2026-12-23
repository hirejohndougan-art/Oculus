-- The people a site names in public: archivists, volunteers, staff, board
-- (T-201, D-730; core: `@oculus/core/personnel`; service: personnel.ts).
-- Numbered from chat L7's own range in docs/BUILD-LEAN.md (0740 to 0749), renumbered to 0824 at the merge.
--
-- Not a sign-in role: nothing here is read when deciding what someone may
-- do. `user_id` only says whose profile it is, so they may keep it
-- themselves; a profile of someone with no account has none.
--
-- personnel_types: a site's groups, one document, in the order they show.
-- No row: core's four. personnel_profiles: a person on one site, core's
-- PersonnelProfile as `details`; `listed` false keeps it and shows nothing
-- of it. Taken off for good by deleting the row. personnel_events: the
-- change log, append-only: who did what to whose profile, by the name it had.
--
-- public_site_personnel(org, site): the only way the public reader (D-080)
-- sees any of it: the site's listed people with their name, group and
-- address, and of the rest **only the fields each profile's `show` names**.
-- Whose account it is, who changed it and what is turned off never leave
-- the database.

CREATE TABLE public.personnel_types (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  types jsonb NOT NULL CONSTRAINT personnel_types_list CHECK (jsonb_typeof(types) = 'array'),
  version integer NOT NULL CONSTRAINT personnel_types_version CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE TABLE public.personnel_profiles (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL CONSTRAINT personnel_profiles_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  slug text NOT NULL CONSTRAINT personnel_profiles_slug
    CHECK (char_length(slug) <= 80 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  type_key text NOT NULL CONSTRAINT personnel_profiles_type
    CHECK (char_length(type_key) <= 40 AND type_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  user_id uuid REFERENCES public.users (id),
  listed boolean NOT NULL,
  position integer NOT NULL CONSTRAINT personnel_profiles_position CHECK (position >= 0),
  details jsonb NOT NULL CONSTRAINT personnel_profiles_details CHECK (
    jsonb_typeof(details) = 'object' AND jsonb_typeof(details -> 'show') IS NOT DISTINCT FROM 'array'),
  version integer NOT NULL CONSTRAINT personnel_profiles_version CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT personnel_profiles_slug_unique UNIQUE (organization_id, site_id, slug),
  CONSTRAINT personnel_profiles_one_each UNIQUE (organization_id, site_id, user_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX personnel_profiles_user ON public.personnel_profiles (user_id)
  WHERE user_id IS NOT NULL;

CREATE TABLE public.personnel_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL,
  -- Null for a change of the site's groups or their order.
  profile_id uuid,
  action text NOT NULL CONSTRAINT personnel_events_action
    CHECK (action IN ('marked', 'changed', 'listed', 'unlisted', 'unmarked', 'groups', 'order')),
  -- The profile's name then; empty for the groups and the order.
  name text NOT NULL,
  actor_id uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT personnel_events_whose CHECK ((profile_id IS NULL) = (action IN ('groups', 'order'))),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX personnel_events_time
  ON public.personnel_events (organization_id, recorded_at DESC, id DESC);

CREATE TRIGGER personnel_events_stamp BEFORE INSERT ON public.personnel_events
  FOR EACH ROW EXECUTE FUNCTION public.care_log_stamp();
ALTER TABLE public.personnel_events ENABLE ALWAYS TRIGGER personnel_events_stamp;
CREATE TRIGGER personnel_events_append_only BEFORE UPDATE OR DELETE ON public.personnel_events
  FOR EACH ROW EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.personnel_events ENABLE ALWAYS TRIGGER personnel_events_append_only;
CREATE TRIGGER personnel_events_no_truncate BEFORE TRUNCATE ON public.personnel_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.personnel_events ENABLE ALWAYS TRIGGER personnel_events_no_truncate;

CREATE FUNCTION public.public_site_personnel(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object(
    'types', (SELECT t.types FROM public.personnel_types t
              WHERE t.organization_id = p_org AND t.site_id = p_site),
    'people', coalesce((
      SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'slug', p.slug,
        'type', p.type_key,
        'name', p.details -> 'name',
        'title', CASE WHEN p.details -> 'show' ? 'title' THEN p.details -> 'title' END,
        'photoMediaId', CASE WHEN p.details -> 'show' ? 'photo' THEN p.details -> 'photoMediaId' END,
        'biography', CASE WHEN p.details -> 'show' ? 'biography' THEN p.details -> 'biography' END,
        'expertise', CASE WHEN p.details -> 'show' ? 'expertise' THEN p.details -> 'expertise' END,
        'since', CASE WHEN p.details -> 'show' ? 'years' THEN p.details -> 'since' END,
        'until', CASE WHEN p.details -> 'show' ? 'years' THEN p.details -> 'until' END,
        'email', CASE WHEN p.details -> 'show' ? 'email' THEN p.details -> 'email' END,
        'phone', CASE WHEN p.details -> 'show' ? 'phone' THEN p.details -> 'phone' END,
        'website', CASE WHEN p.details -> 'show' ? 'website' THEN p.details -> 'website' END
      )) ORDER BY p.position, p.slug)
      FROM (SELECT * FROM public.personnel_profiles q
            WHERE q.organization_id = p_org AND q.site_id = p_site AND q.listed
            ORDER BY q.position, q.slug LIMIT 500) p), '[]'::jsonb))
$$;
