-- Visitor groups and cultural protocols (T-172a, D-502), as Mukurtu's.
--
-- visitor_groups: a site's groups of public visitors (a family, a community
-- or tribe, members, approved researchers). Members come with visitor
-- accounts (T-172c); a group grants no staff permission of any kind.
--
-- cultural_protocols: a site's protocols. `access` says who may see a
-- record put under one: open (anyone), group (signed-in visitors in any of
-- the site's groups) or strict (signed-in visitors in one of the groups the
-- protocol names, cultural_protocol_groups). An optional time of year
-- (season_from to season_to, "MM-DD", both days included, wrapping past
-- the new year) limits it further, on the organization's own day (D-103).
--
-- record_protocols: at most one protocol on a record. It covers the record,
-- the records filed below it and the digital assets that represent any of
-- them (record_protocol_hides).
--
-- record_public_on_site, through which every public read decides whether a
-- record is public (0017, 0298), now also refuses a record that
-- record_protocol_hides: under a protocol, or below one, that isn't open
-- and in season today. Until visitors can sign in (T-172c) no public read
-- has anyone inside a protocol, so such a record is public to no one, as
-- "page not found" (D-133). An organization with no record under a
-- protocol that can hide pays one short probe for this.
--
-- Every change is logged (cultural_protocol_events, append-only). Who may
-- change what is the service's decision (site.settings for groups and
-- protocols; the record's editors or publishers to put a record under one,
-- records.publish to take it off).

CREATE TABLE public.visitor_groups (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  name text NOT NULL
    CHECK (char_length(name) BETWEEN 1 AND 200 AND btrim(name) = name
           AND name !~ '[\x01-\x1f\x7f-\x9f]'),
  kind text NOT NULL
    CHECK (kind IN ('family', 'community', 'members', 'researchers', 'other')),
  description text NOT NULL DEFAULT ''
    CHECK (char_length(description) <= 2000),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE UNIQUE INDEX visitor_groups_name
  ON public.visitor_groups (organization_id, site_id, lower(name));

CREATE TABLE public.cultural_protocols (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  name text NOT NULL
    CHECK (char_length(name) BETWEEN 1 AND 200 AND btrim(name) = name
           AND name !~ '[\x01-\x1f\x7f-\x9f]'),
  description text NOT NULL DEFAULT ''
    CHECK (char_length(description) <= 2000),
  access text NOT NULL CHECK (access IN ('open', 'group', 'strict')),
  season_from text CHECK (season_from ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  season_to text CHECK (season_to ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT cultural_protocols_season CHECK ((season_from IS NULL) = (season_to IS NULL)),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE UNIQUE INDEX cultural_protocols_name
  ON public.cultural_protocols (organization_id, site_id, lower(name));

-- The groups a strict protocol names, of the protocol's own site. A group
-- named here can't be removed (the service says which protocols name it).
CREATE TABLE public.cultural_protocol_groups (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  protocol_id uuid NOT NULL,
  group_id uuid NOT NULL,
  PRIMARY KEY (organization_id, protocol_id, group_id),
  FOREIGN KEY (organization_id, protocol_id, site_id)
    REFERENCES public.cultural_protocols (organization_id, id, site_id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, group_id, site_id)
    REFERENCES public.visitor_groups (organization_id, id, site_id)
);

CREATE INDEX cultural_protocol_groups_group
  ON public.cultural_protocol_groups (organization_id, group_id);

-- A record's protocol. A protocol in use can't be removed.
CREATE TABLE public.record_protocols (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  protocol_id uuid NOT NULL,
  set_by uuid NOT NULL REFERENCES public.users (id),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, protocol_id)
    REFERENCES public.cultural_protocols (organization_id, id)
);

CREATE INDEX record_protocols_protocol
  ON public.record_protocols (organization_id, protocol_id, record_id);

CREATE TABLE public.cultural_protocol_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  site_id uuid,
  action text NOT NULL
    CHECK (action IN ('group_made', 'group_changed', 'group_removed',
                      'protocol_made', 'protocol_changed', 'protocol_removed',
                      'record_set', 'record_cleared')),
  -- The group or protocol changed, or the protocol a record was put under or taken from.
  subject_id uuid NOT NULL,
  record_id uuid,
  -- Its name at the time, so the log reads after it is removed.
  subject_name text NOT NULL CHECK (char_length(subject_name) BETWEEN 1 AND 200),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  CHECK ((action IN ('record_set', 'record_cleared')) = (record_id IS NOT NULL)),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX cultural_protocol_events_time
  ON public.cultural_protocol_events (organization_id, occurred_at DESC, id DESC);
CREATE INDEX cultural_protocol_events_record
  ON public.cultural_protocol_events (organization_id, record_id, occurred_at DESC)
  WHERE record_id IS NOT NULL;

CREATE FUNCTION public.cultural_protocol_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'cultural_protocol_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER cultural_protocol_events_check_new
  BEFORE INSERT ON public.cultural_protocol_events
  FOR EACH ROW EXECUTE FUNCTION public.cultural_protocol_events_check_new();

CREATE FUNCTION public.cultural_protocol_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'cultural_protocol_events_append_only';
END
$$;

CREATE TRIGGER cultural_protocol_events_append_only
  BEFORE UPDATE OR DELETE ON public.cultural_protocol_events
  FOR EACH ROW EXECUTE FUNCTION public.cultural_protocol_events_append_only();

CREATE TRIGGER cultural_protocol_events_no_truncate
  BEFORE TRUNCATE ON public.cultural_protocol_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.cultural_protocol_events_append_only();

-- A group or protocol stays on its site, a strict protocol's groups are of
-- its site, and a record's protocol is of its home site when it is set.
CREATE FUNCTION public.cultural_protocols_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  found_site uuid;
BEGIN
  IF TG_TABLE_NAME IN ('visitor_groups', 'cultural_protocols') THEN
    IF TG_OP = 'UPDATE' AND (NEW.organization_id IS DISTINCT FROM OLD.organization_id
                             OR NEW.site_id IS DISTINCT FROM OLD.site_id
                             OR NEW.id IS DISTINCT FROM OLD.id) THEN
      RAISE EXCEPTION 'A group or protocol stays on its site.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'cultural_protocols_identity';
    END IF;
    RETURN NEW;
  END IF;
  -- record_protocols.
  SELECT r.site_id INTO found_site FROM public.records r
    WHERE r.organization_id = NEW.organization_id AND r.id = NEW.record_id FOR SHARE;
  IF NOT EXISTS (SELECT 1 FROM public.cultural_protocols c
                 WHERE c.organization_id = NEW.organization_id AND c.id = NEW.protocol_id
                   AND c.site_id = found_site) THEN
    RAISE EXCEPTION 'A record is put under a protocol of its own site.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_protocols_site';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER visitor_groups_check
  BEFORE UPDATE ON public.visitor_groups
  FOR EACH ROW EXECUTE FUNCTION public.cultural_protocols_check();
CREATE TRIGGER cultural_protocols_check
  BEFORE UPDATE ON public.cultural_protocols
  FOR EACH ROW EXECUTE FUNCTION public.cultural_protocols_check();
CREATE TRIGGER record_protocols_check
  BEFORE INSERT OR UPDATE ON public.record_protocols
  FOR EACH ROW EXECUTE FUNCTION public.cultural_protocols_check();

ALTER TABLE public.visitor_groups ENABLE ALWAYS TRIGGER visitor_groups_check;
ALTER TABLE public.cultural_protocols ENABLE ALWAYS TRIGGER cultural_protocols_check;
ALTER TABLE public.record_protocols ENABLE ALWAYS TRIGGER record_protocols_check;
ALTER TABLE public.cultural_protocol_events ENABLE ALWAYS TRIGGER cultural_protocol_events_check_new;
ALTER TABLE public.cultural_protocol_events ENABLE ALWAYS TRIGGER cultural_protocol_events_append_only;
ALTER TABLE public.cultural_protocol_events ENABLE ALWAYS TRIGGER cultural_protocol_events_no_truncate;

-- Whether record r is kept from the public by a protocol: r, a record r is
-- filed below, the record r represents, or one that record is filed below
-- is under a protocol that isn't open, or is out of its time of year on the
-- organization's day today. The same rule as core's protocolAllows for a
-- visitor who isn't signed in. A short probe when the organization has no
-- record under a protocol that isn't open or has a time of year.
CREATE FUNCTION public.record_protocol_hides(r public.records) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.record_protocols x
                 JOIN public.cultural_protocols c
                   ON c.organization_id = x.organization_id AND c.id = x.protocol_id
                 WHERE x.organization_id = r.organization_id
                   AND (c.access <> 'open' OR c.season_from IS NOT NULL))
     AND EXISTS (
       WITH RECURSIVE up(id, depth) AS (
         SELECT v.id, 0 FROM (VALUES (r.id), (r.represents_id)) AS v(id)
         WHERE v.id IS NOT NULL
         UNION
         SELECT p.parent_id, up.depth + 1
         FROM up
         JOIN public.records p ON p.organization_id = r.organization_id AND p.id = up.id
         WHERE p.parent_id IS NOT NULL AND up.depth < 1000
       ),
       today AS (
         SELECT to_char(now() AT TIME ZONE o.time_zone, 'MM-DD') AS day
         FROM public.organizations o WHERE o.id = r.organization_id
       )
       SELECT 1
       FROM up
       JOIN public.record_protocols x
         ON x.organization_id = r.organization_id AND x.record_id = up.id
       JOIN public.cultural_protocols c
         ON c.organization_id = x.organization_id AND c.id = x.protocol_id
       LEFT JOIN today ON true
       WHERE c.access <> 'open'
          OR (c.season_from IS NOT NULL AND NOT coalesce(
                CASE WHEN c.season_from <= c.season_to
                     THEN today.day BETWEEN c.season_from AND c.season_to
                     ELSE today.day >= c.season_from OR today.day <= c.season_to END,
                false))
     )
$$;

-- 0493's record_public_on_site (a showing counts only at the record's home
-- site, and a scan shows where the item it represents is shown), and a
-- record a protocol keeps from the public left out (T-172a, D-502).
CREATE OR REPLACE FUNCTION public.record_public_on_site(r public.records, s uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT r.workflow_state = 'published' AND r.site_id IS NOT NULL
    AND (r.site_id = s
         OR EXISTS (SELECT 1 FROM public.record_site_showings w
                    WHERE w.organization_id = r.organization_id AND w.record_id = r.id
                      AND w.site_id = s AND w.home_site_id = r.site_id)
         OR (r.kind = 'digital_asset' AND r.represents_id IS NOT NULL
             AND EXISTS (SELECT 1
                         FROM public.records i
                         JOIN public.record_site_showings w
                           ON w.organization_id = i.organization_id AND w.record_id = i.id
                          AND w.site_id = s AND w.home_site_id = i.site_id
                         WHERE i.organization_id = r.organization_id
                           AND i.id = r.represents_id
                           AND i.site_id = r.site_id
                           AND i.workflow_state = 'published')))
    AND NOT public.record_protocol_hides(r)
$$;
