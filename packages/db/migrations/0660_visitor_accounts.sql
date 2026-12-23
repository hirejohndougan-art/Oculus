-- Visitor accounts and group membership (T-172c, D-658). Numbered from
-- T-172c's own range in docs/BUILD-LEAN.md (0660 to 0664).
--
-- visitor_sign_in_sites: whether a site lets the public sign in. No row, or
-- `enabled` false: nobody can, and no visitor's session counts.
--
-- visitor_accounts: a site's signed-in public visitors, one per email
-- address and site. NOT staff accounts: nothing here refers to `users`, no
-- permission, role or session table refers to these, and no staff route
-- reads them. An address staff added to a group has a row before its owner
-- ever signs in (`last_signed_in_at` null).
--
-- visitor_sign_in_codes: a code emailed to an address, for the browser that
-- asked (its token's SHA-256 is the key; the code is stored only as the
-- SHA-256 of the token and the code together, so nobody reading the table
-- can work a code out). At most 10 minutes and 5 tries.
--
-- visitor_sessions: a signed-in visitor's browser, the token stored only as
-- its SHA-256, at most 7 days, never lengthened.
--
-- visitor_group_members: who is in a visitor group (0553), and which of
-- them are its stewards (they add and remove its other members on the
-- public site). visitor_group_events: the change log, append-only.
--
-- record_protocol_hides (0553) now lets a signed-in visitor of the
-- protocol's own site through, by the rule in core's protocolAllows:
-- `group`, a member of any of the site's groups; `strict`, a member of one
-- the protocol names; never outside the protocol's time of year. The
-- visitor is the one whose session's hash the public reader's transaction
-- holds in `oculus.visitor_session`; visitor_sees_protocol checks that
-- session itself, so the setting alone opens nothing. Every other read, all
-- the staff's, the listings', the passes' and 0556's triggers included, has
-- no such setting and answers as before.

CREATE TABLE public.visitor_sign_in_sites (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  enabled boolean NOT NULL,
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE TABLE public.visitor_accounts (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  email text NOT NULL
    CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(email)
           AND email ~ '^[^[:space:][:cntrl:]@]+@[^[:space:][:cntrl:]@]+$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_signed_in_at timestamptz,
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, id, site_id),
  UNIQUE (organization_id, site_id, email),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE TABLE public.visitor_sign_in_codes (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254 AND email = lower(email)),
  code_hash text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  tries smallint NOT NULL DEFAULT 0 CHECK (tries BETWEEN 0 AND 5),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes'),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

-- How many codes an address asked for lately, and the cleanup by time.
CREATE INDEX visitor_sign_in_codes_email
  ON public.visitor_sign_in_codes (organization_id, site_id, email, created_at);
CREATE INDEX visitor_sign_in_codes_expiry ON public.visitor_sign_in_codes (expires_at);

CREATE TABLE public.visitor_sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  visitor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '7 days'),
  FOREIGN KEY (organization_id, visitor_id, site_id)
    REFERENCES public.visitor_accounts (organization_id, id, site_id) ON DELETE CASCADE
);

CREATE INDEX visitor_sessions_visitor
  ON public.visitor_sessions (organization_id, visitor_id, created_at);
CREATE INDEX visitor_sessions_expiry ON public.visitor_sessions (expires_at);

CREATE TABLE public.visitor_group_members (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  group_id uuid NOT NULL,
  visitor_id uuid NOT NULL,
  steward boolean NOT NULL DEFAULT false,
  -- Who added them: a person on the staff, or (null) one of the group's stewards.
  added_by uuid REFERENCES public.users (id),
  added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, group_id, visitor_id),
  FOREIGN KEY (organization_id, group_id, site_id)
    REFERENCES public.visitor_groups (organization_id, id, site_id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, visitor_id, site_id)
    REFERENCES public.visitor_accounts (organization_id, id, site_id) ON DELETE CASCADE
);

CREATE INDEX visitor_group_members_visitor
  ON public.visitor_group_members (organization_id, visitor_id);

-- The log names visitors by ID only: when a visitor deletes their account,
-- their address is gone from everywhere.
CREATE TABLE public.visitor_group_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  site_id uuid NOT NULL,
  action text NOT NULL
    CHECK (action IN ('sign_in_on', 'sign_in_off', 'member_added', 'member_removed',
                      'steward_made', 'steward_ended')),
  group_id uuid,
  -- The group's name at the time, so the log reads after it is removed.
  group_name text CHECK (char_length(group_name) BETWEEN 1 AND 200),
  visitor_id uuid,
  -- Exactly one of the two did it: a person on the staff, or a visitor
  -- (one of the group's stewards, or the member leaving it).
  actor_id uuid REFERENCES public.users (id),
  actor_visitor_id uuid,
  PRIMARY KEY (organization_id, id),
  CHECK ((actor_id IS NULL) <> (actor_visitor_id IS NULL)),
  CHECK ((action IN ('sign_in_on', 'sign_in_off'))
         = (group_id IS NULL AND group_name IS NULL AND visitor_id IS NULL)),
  CHECK ((group_id IS NULL) = (group_name IS NULL) AND (group_id IS NULL) = (visitor_id IS NULL)),
  -- Only the staff turn sign-in on or off, or make and end stewards.
  CHECK (actor_visitor_id IS NULL OR action IN ('member_added', 'member_removed'))
);

CREATE INDEX visitor_group_events_time
  ON public.visitor_group_events (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.visitor_group_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'visitor_group_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER visitor_group_events_check_new
  BEFORE INSERT ON public.visitor_group_events
  FOR EACH ROW EXECUTE FUNCTION public.visitor_group_events_check_new();

CREATE FUNCTION public.visitor_group_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'visitor_group_events_append_only';
END
$$;

CREATE TRIGGER visitor_group_events_append_only
  BEFORE UPDATE OR DELETE ON public.visitor_group_events
  FOR EACH ROW EXECUTE FUNCTION public.visitor_group_events_append_only();

CREATE TRIGGER visitor_group_events_no_truncate
  BEFORE TRUNCATE ON public.visitor_group_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.visitor_group_events_append_only();

-- An account keeps its site and address, a member their group, a session
-- and a code everything but a code's tries, which only go up.
CREATE FUNCTION public.visitor_accounts_fixed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (CASE TG_TABLE_NAME
       WHEN 'visitor_accounts' THEN
         to_jsonb(NEW) - 'last_signed_in_at' IS DISTINCT FROM to_jsonb(OLD) - 'last_signed_in_at'
       WHEN 'visitor_group_members' THEN
         to_jsonb(NEW) - 'steward' IS DISTINCT FROM to_jsonb(OLD) - 'steward'
       WHEN 'visitor_sign_in_codes' THEN
         to_jsonb(NEW) - 'tries' IS DISTINCT FROM to_jsonb(OLD) - 'tries'
         OR (to_jsonb(NEW) ->> 'tries')::int <= (to_jsonb(OLD) ->> 'tries')::int
       ELSE true
     END) THEN
    RAISE EXCEPTION 'A visitor''s account, membership, session or code keeps what it was made with.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'visitor_accounts_fixed';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER visitor_accounts_fixed BEFORE UPDATE ON public.visitor_accounts
  FOR EACH ROW EXECUTE FUNCTION public.visitor_accounts_fixed();
CREATE TRIGGER visitor_group_members_fixed BEFORE UPDATE ON public.visitor_group_members
  FOR EACH ROW EXECUTE FUNCTION public.visitor_accounts_fixed();
CREATE TRIGGER visitor_sign_in_codes_fixed BEFORE UPDATE ON public.visitor_sign_in_codes
  FOR EACH ROW EXECUTE FUNCTION public.visitor_accounts_fixed();
CREATE TRIGGER visitor_sessions_fixed BEFORE UPDATE ON public.visitor_sessions
  FOR EACH ROW EXECUTE FUNCTION public.visitor_accounts_fixed();

ALTER TABLE public.visitor_accounts ENABLE ALWAYS TRIGGER visitor_accounts_fixed;
ALTER TABLE public.visitor_group_members ENABLE ALWAYS TRIGGER visitor_group_members_fixed;
ALTER TABLE public.visitor_sign_in_codes ENABLE ALWAYS TRIGGER visitor_sign_in_codes_fixed;
ALTER TABLE public.visitor_sessions ENABLE ALWAYS TRIGGER visitor_sessions_fixed;
ALTER TABLE public.visitor_group_events ENABLE ALWAYS TRIGGER visitor_group_events_check_new;
ALTER TABLE public.visitor_group_events ENABLE ALWAYS TRIGGER visitor_group_events_append_only;
ALTER TABLE public.visitor_group_events ENABLE ALWAYS TRIGGER visitor_group_events_no_truncate;

-- Whether a site lets the public sign in now, for its public pages.
CREATE FUNCTION public.public_visitor_sign_in(p_org uuid, p_site uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.visitor_sign_in_sites v
                 WHERE v.organization_id = p_org AND v.site_id = p_site AND v.enabled)
$$;

-- Whether the visitor whose session this transaction names
-- (`oculus.visitor_session`: the SHA-256 of their token, in hex) may see
-- records under a protocol, its time of year aside: signed in to the
-- protocol's own site, which still lets visitors sign in, the session not
-- over, and a member of the groups the protocol asks for. False without
-- such a session. It answers about the asker's own session only.
CREATE FUNCTION public.visitor_sees_protocol(p_org uuid, p_protocol uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.visitor_sessions s
    JOIN public.visitor_sign_in_sites o
      ON o.organization_id = s.organization_id AND o.site_id = s.site_id AND o.enabled
    JOIN public.cultural_protocols c
      ON c.organization_id = s.organization_id AND c.site_id = s.site_id
    JOIN public.visitor_group_members m
      ON m.organization_id = s.organization_id AND m.visitor_id = s.visitor_id
     AND m.site_id = c.site_id
    WHERE s.token_hash = current_setting('oculus.visitor_session', true)
      AND s.expires_at > clock_timestamp()
      AND s.organization_id = p_org AND c.id = p_protocol
      AND (c.access = 'group'
           OR (c.access = 'strict'
               AND EXISTS (SELECT 1 FROM public.cultural_protocol_groups g
                           WHERE g.organization_id = c.organization_id
                             AND g.protocol_id = c.id AND g.group_id = m.group_id))))
$$;

-- 0553's rule, with a signed-in visitor's groups. Every protocol above a
-- record must let them through, each in its own time of year.
CREATE OR REPLACE FUNCTION public.record_protocol_hides(r public.records) RETURNS boolean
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
       WHERE (c.access <> 'open'
              AND NOT public.visitor_sees_protocol(c.organization_id, c.id))
          OR (c.season_from IS NOT NULL AND NOT coalesce(
                CASE WHEN c.season_from <= c.season_to
                     THEN today.day BETWEEN c.season_from AND c.season_to
                     ELSE today.day >= c.season_from OR today.day <= c.season_to END,
                false))
     )
$$;
