-- Community records (T-174, D-661): other people's descriptions of one item,
-- as Mukurtu's community records.
--
-- community_records: a description of a record written by, or taken down
-- from, a community, family or person, beside the record's own: its own
-- title, description, dates, names, language and author, who it is credited
-- to, its own cultural protocol (0553) and its own review. It is never
-- merged into the record: nothing here is read into the record's fields, its
-- Dublin Core, OAI-PMH, EAD or JSON-LD.
--
--   * State: draft, review, published, withdrawn. Only words in review are
--     published, and published words never change in place (a change takes
--     the description off the public and back to review), so what the public
--     reads is exactly what was reviewed: community_records_check holds
--     this whoever writes.
--   * protocol_id: at most one protocol, of the record's home site when it
--     is set. The record's own protocol covers it as well (a hidden record
--     has no page at all).
--   * contact_email and staff_note are staff-only, never public.
--   * words: what the public search looks in, joined live at each search
--     (never copied to public_search_documents), so a description hidden or
--     withdrawn is out of the search in the same moment.
--
-- community_invitations: a link staff made for a community, family or person
-- to write theirs. Its secret is never stored, only its SHA-256. It works
-- once and runs out at most 90 days after it was made; what is sent waits in
-- review. Like 0207's links: from open to used or withdrawn, nothing else.
--
-- community_record_events: every change, with the description as it was
-- left (append-only), read back when a deleted record is restored.
--
-- public_community_records: a public record's descriptions the public may
-- read now. Who may change what is the service's decision.

CREATE TABLE public.community_records (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  record_id uuid NOT NULL,
  voice text NOT NULL CHECK (voice IN ('community', 'family', 'person')),
  -- The community, family or person it is credited to.
  credit text NOT NULL
    CHECK (char_length(credit) BETWEEN 1 AND 200 AND btrim(credit) = credit
           AND credit !~ '[\x01-\x1f\x7f-\x9f]'),
  -- Who wrote it down, when that is someone else or one of them; '' for none.
  author text NOT NULL DEFAULT ''
    CHECK (char_length(author) <= 200 AND btrim(author) = author
           AND author !~ '[\x01-\x1f\x7f-\x9f]'),
  title text NOT NULL
    CHECK (char_length(title) BETWEEN 1 AND 300 AND btrim(title) = title
           AND title !~ '[\x01-\x1f\x7f-\x9f]'),
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 20000),
  -- Dates in their own words ("the winter Grandmother was born").
  dates text NOT NULL DEFAULT ''
    CHECK (char_length(dates) <= 200 AND btrim(dates) = dates
           AND dates !~ '[\x01-\x1f\x7f-\x9f]'),
  -- The people, places or things it names, one a line.
  names text NOT NULL DEFAULT '' CHECK (char_length(names) <= 11000),
  language text CHECK (language ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,4}$'),
  protocol_id uuid,
  state text NOT NULL CHECK (state IN ('draft', 'review', 'published', 'withdrawn')),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  contact_email text CHECK (char_length(contact_email) BETWEEN 3 AND 254),
  staff_note text NOT NULL DEFAULT '' CHECK (char_length(staff_note) <= 2000),
  -- The invitation it was written through, if it was.
  invitation_id uuid,
  -- Null when the invited community sent it.
  made_by uuid REFERENCES public.users (id),
  made_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  published_by uuid REFERENCES public.users (id),
  published_at timestamptz,
  words tsvector GENERATED ALWAYS AS (
    to_tsvector('pg_catalog.simple'::regconfig,
      title || E'\n' || description || E'\n' || credit || E'\n' || author || E'\n'
      || dates || E'\n' || names)) STORED,
  CONSTRAINT community_records_published
    CHECK ((state = 'published') = (published_at IS NOT NULL)
           AND (published_at IS NULL) = (published_by IS NULL)),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, protocol_id)
    REFERENCES public.cultural_protocols (organization_id, id)
);

CREATE INDEX community_records_record
  ON public.community_records (organization_id, record_id, made_at, id);
CREATE INDEX community_records_protocol
  ON public.community_records (organization_id, protocol_id) WHERE protocol_id IS NOT NULL;
CREATE INDEX community_records_words
  ON public.community_records USING gin (words) WHERE state = 'published';

CREATE TABLE public.community_invitations (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  record_id uuid NOT NULL,
  -- The site whose public host opens it: the record's when it was made.
  site_id uuid NOT NULL,
  token_hash text NOT NULL CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  voice text NOT NULL CHECK (voice IN ('community', 'family', 'person')),
  invited text NOT NULL
    CHECK (char_length(invited) BETWEEN 1 AND 200 AND btrim(invited) = invited
           AND invited !~ '[\x01-\x1f\x7f-\x9f]'),
  -- What staff say to them on the page.
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 2000),
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.users (id),
  CONSTRAINT community_invitations_token_unique UNIQUE (token_hash),
  CONSTRAINT community_invitations_lifetime
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '90 days'),
  CONSTRAINT community_invitations_revoked CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
  CONSTRAINT community_invitations_used_or_revoked
    CHECK (used_at IS NULL OR revoked_at IS NULL),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX community_invitations_record
  ON public.community_invitations (organization_id, record_id, created_at DESC, id);

CREATE TABLE public.community_record_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- No foreign keys: the log outlives the record and the description.
  record_id uuid NOT NULL,
  -- The description or the invitation it is about.
  subject_id uuid NOT NULL,
  action text NOT NULL
    CHECK (action IN ('made', 'received', 'changed', 'submitted', 'published', 'returned',
                      'withdrawn', 'protocol_set', 'protocol_cleared', 'removed', 'restored',
                      'invited', 'invitation_withdrawn')),
  -- Who it is credited to (or was invited), so the log reads after it is gone.
  credit text NOT NULL CHECK (char_length(credit) BETWEEN 1 AND 200),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  -- The description as the change left it, without its contact address;
  -- null for an invitation or a removal.
  snapshot jsonb CHECK (jsonb_typeof(snapshot) = 'object'),
  -- Null when the invited community sent it (or a job put it back after that).
  actor_id uuid REFERENCES public.users (id),
  CHECK (actor_id IS NOT NULL OR action IN ('received', 'restored')),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX community_record_events_record
  ON public.community_record_events (organization_id, record_id, occurred_at DESC);
CREATE INDEX community_record_events_time
  ON public.community_record_events (organization_id, occurred_at DESC, id DESC);

-- The rules above, whoever writes.
CREATE FUNCTION public.community_records_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  same_words boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state NOT IN ('draft', 'review') THEN
      RAISE EXCEPTION 'A new description waits for its review.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'community_records_reviewed';
    END IF;
  ELSE
    IF (NEW.organization_id, NEW.id, NEW.record_id, NEW.made_by, NEW.made_at, NEW.invitation_id)
       IS DISTINCT FROM
       (OLD.organization_id, OLD.id, OLD.record_id, OLD.made_by, OLD.made_at, OLD.invitation_id)
    THEN
      RAISE EXCEPTION 'A description stays with its record.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'community_records_identity';
    END IF;
    same_words := (NEW.voice, NEW.credit, NEW.author, NEW.title, NEW.description, NEW.dates,
                   NEW.names, NEW.language)
                  IS NOT DISTINCT FROM
                  (OLD.voice, OLD.credit, OLD.author, OLD.title, OLD.description, OLD.dates,
                   OLD.names, OLD.language);
    IF NEW.state = 'published'
       AND NOT (OLD.state IN ('review', 'published') AND same_words) THEN
      RAISE EXCEPTION 'Only a description in review is published, as it was reviewed.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'community_records_reviewed';
    END IF;
  END IF;
  -- Its protocol is of the record's home site when it is set.
  IF NEW.protocol_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.protocol_id IS DISTINCT FROM OLD.protocol_id)
     AND NOT EXISTS (SELECT 1
                     FROM public.cultural_protocols c
                     JOIN public.records r
                       ON r.organization_id = c.organization_id AND r.site_id = c.site_id
                     WHERE c.organization_id = NEW.organization_id AND c.id = NEW.protocol_id
                       AND r.id = NEW.record_id) THEN
    RAISE EXCEPTION 'A description is put under a protocol of its record''s own site.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'community_records_protocol_site';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER community_records_check
  BEFORE INSERT OR UPDATE ON public.community_records
  FOR EACH ROW EXECUTE FUNCTION public.community_records_check();

CREATE FUNCTION public.community_invitations_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.used_at IS NOT NULL OR NEW.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'A new invitation is open.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'community_invitations_open';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.organization_id, NEW.id, NEW.record_id, NEW.site_id, NEW.token_hash, NEW.voice,
      NEW.invited, NEW.message, NEW.created_by, NEW.created_at, NEW.expires_at)
     IS DISTINCT FROM
     (OLD.organization_id, OLD.id, OLD.record_id, OLD.site_id, OLD.token_hash, OLD.voice,
      OLD.invited, OLD.message, OLD.created_by, OLD.created_at, OLD.expires_at)
     OR OLD.used_at IS NOT NULL OR OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'An invitation is only used or withdrawn, once.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'community_invitations_fixed';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER community_invitations_check
  BEFORE INSERT OR UPDATE ON public.community_invitations
  FOR EACH ROW EXECUTE FUNCTION public.community_invitations_check();

CREATE FUNCTION public.community_record_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'community_record_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER community_record_events_check_new
  BEFORE INSERT ON public.community_record_events
  FOR EACH ROW EXECUTE FUNCTION public.community_record_events_check_new();

CREATE FUNCTION public.community_record_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'community_record_events_append_only';
END
$$;

CREATE TRIGGER community_record_events_append_only
  BEFORE UPDATE OR DELETE ON public.community_record_events
  FOR EACH ROW EXECUTE FUNCTION public.community_record_events_append_only();

CREATE TRIGGER community_record_events_no_truncate
  BEFORE TRUNCATE ON public.community_record_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.community_record_events_append_only();

ALTER TABLE public.community_records ENABLE ALWAYS TRIGGER community_records_check;
ALTER TABLE public.community_invitations ENABLE ALWAYS TRIGGER community_invitations_check;
ALTER TABLE public.community_record_events ENABLE ALWAYS TRIGGER community_record_events_check_new;
ALTER TABLE public.community_record_events ENABLE ALWAYS TRIGGER community_record_events_append_only;
ALTER TABLE public.community_record_events ENABLE ALWAYS TRIGGER community_record_events_no_truncate;

-- Whether a description is before the public now: published, and under no
-- protocol, or an open one in its time of year on the organization's day
-- (core's protocolAllows for a visitor who isn't signed in, as
-- record_protocol_hides). A protocol that can't be read hides it.
CREATE FUNCTION public.community_record_shown(c public.community_records) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT c.state = 'published'
     AND (c.protocol_id IS NULL
          OR EXISTS (
            SELECT 1
            FROM public.cultural_protocols p
            JOIN public.organizations o ON o.id = p.organization_id
            CROSS JOIN LATERAL (SELECT to_char(now() AT TIME ZONE o.time_zone, 'MM-DD') AS day) t
            WHERE p.organization_id = c.organization_id AND p.id = c.protocol_id
              AND p.access = 'open'
              AND (p.season_from IS NULL
                   OR CASE WHEN p.season_from <= p.season_to
                           THEN t.day BETWEEN p.season_from AND p.season_to
                           ELSE t.day >= p.season_from OR t.day <= p.season_to END)))
$$;

-- The descriptions of a record public on the site that the public may read
-- now, in the order they were made. Nothing for a record that isn't public
-- there; nothing says that one is kept back. SECURITY DEFINER like the other
-- public reader functions (S-019, D-080), so the public reader needs no
-- privilege on community_records.
CREATE FUNCTION public.public_community_records(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id,
           'voice', c.voice,
           'credit', c.credit,
           'author', c.author,
           'title', c.title,
           'description', c.description,
           'dates', c.dates,
           'names', c.names,
           'language', c.language)
         ORDER BY c.made_at, c.id), '[]'::jsonb)
  FROM public.records r
  JOIN public.community_records c
    ON c.organization_id = r.organization_id AND c.record_id = r.id
  WHERE r.organization_id = p_org AND r.id = p_record
    AND public.record_public_on_site(r, p_site)
    AND public.community_record_shown(c)
$$;
