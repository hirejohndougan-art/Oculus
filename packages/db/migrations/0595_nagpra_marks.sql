-- The NAGPRA mark (T-171b1, D-602; D-503's design; core: `@oculus/core/nagpra`).
--
-- nagpra.view and nagpra.edit: catalog permissions held by no built-in role
-- (not even the site manager, so role_permissions() is unchanged), given
-- through a custom role only; editing comes with seeing. Only 0354's list of
-- allowed keys changes; existing roles and grants are untouched.
--
-- organization_nagpra: whether an organization offers the NAGPRA tools
-- (off until a system manager turns them on; most historical societies hold
-- no such items). Turning them off hides the tools, never a marked record:
-- a mark keeps working whatever the switch says.
--
-- record_nagpra_marks: a record marked possibly NAGPRA-related, with its
-- category, a staff note and the handling instructions consultation gave
-- (storage, treatment, handling). One per record, gone with the record.
--
-- record_nagpra_events: every change (marked, changed, unmarked) with the
-- mark as it was made, append-only, kept after the record goes.
--
-- record_public_on_site: as 0553's, and a marked record (or a scan of one)
-- is never public (D-503: as a cultural protocol, D-502). Consent to show
-- one publicly is not offered: D-503 keeps marked records staff-only.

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
                                    'nagpra.view', 'nagpra.edit',
                                    'site.settings', 'site.people']::text[]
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
                OR 'researchers.view' = ANY (permissions))
           AND (NOT 'nagpra.edit' = ANY (permissions)
                OR 'nagpra.view' = ANY (permissions)));

CREATE TABLE public.organization_nagpra (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations (id) ON DELETE CASCADE,
  enabled boolean NOT NULL,
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE public.record_nagpra_marks (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  category text NOT NULL CHECK (category IN (
    'human_remains', 'associated_funerary_object', 'unassociated_funerary_object',
    'sacred_object', 'cultural_patrimony', 'undetermined')),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 4000),
  handling text NOT NULL DEFAULT '' CHECK (char_length(handling) <= 4000),
  set_by uuid NOT NULL REFERENCES public.users (id),
  set_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE
);

CREATE TABLE public.record_nagpra_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- No foreign key: the log outlives the record.
  record_id uuid NOT NULL,
  -- The mark after the change, or null when it was taken off.
  category text CHECK (category IN (
    'human_remains', 'associated_funerary_object', 'unassociated_funerary_object',
    'sacred_object', 'cultural_patrimony', 'undetermined')),
  note text CHECK (char_length(note) <= 4000),
  handling text CHECK (char_length(handling) <= 4000),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  PRIMARY KEY (organization_id, id)
);

CREATE INDEX record_nagpra_events_record
  ON public.record_nagpra_events (organization_id, record_id, occurred_at DESC);

CREATE FUNCTION public.record_nagpra_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_nagpra_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER record_nagpra_events_check_new
  BEFORE INSERT ON public.record_nagpra_events
  FOR EACH ROW EXECUTE FUNCTION public.record_nagpra_events_check_new();

CREATE FUNCTION public.record_nagpra_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'record_nagpra_events_append_only';
END
$$;

CREATE TRIGGER record_nagpra_events_append_only
  BEFORE UPDATE OR DELETE ON public.record_nagpra_events
  FOR EACH ROW EXECUTE FUNCTION public.record_nagpra_events_append_only();

CREATE TRIGGER record_nagpra_events_no_truncate
  BEFORE TRUNCATE ON public.record_nagpra_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.record_nagpra_events_append_only();

ALTER TABLE public.record_nagpra_events ENABLE ALWAYS TRIGGER record_nagpra_events_check_new;
ALTER TABLE public.record_nagpra_events ENABLE ALWAYS TRIGGER record_nagpra_events_append_only;
ALTER TABLE public.record_nagpra_events ENABLE ALWAYS TRIGGER record_nagpra_events_no_truncate;

-- Whether a NAGPRA mark keeps a record from the public: its own mark, or,
-- for a scan, the mark on the record it shows. Not SECURITY DEFINER: the
-- public functions that call record_public_on_site are, and run as its owner.
CREATE FUNCTION public.record_nagpra_hides(r public.records) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.record_nagpra_marks m
                 WHERE m.organization_id = r.organization_id
                   AND (m.record_id = r.id
                        OR (r.kind = 'digital_asset' AND m.record_id = r.represents_id)))
$$;

-- 0553's record_public_on_site, and a record the NAGPRA mark keeps from the
-- public left out (T-171b1, D-602).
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
    AND NOT public.record_nagpra_hides(r)
$$;

-- A record marked, and every scan of it, leaves the public lists the
-- background pass builds at once, in the marking's own transaction (as
-- 0556 does for a protocol): out of the search index, and deleted for
-- OAI-PMH with a new datestamp so harvesters drop it. The pass leaves
-- marked records out from then on (record_public_on_site, and
-- `protocolHiddenAmong` at write time).
CREATE FUNCTION public.record_nagpra_marks_drop_public() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  hidden uuid[];
BEGIN
  SELECT array_agg(r.id) INTO hidden
  FROM public.records r
  WHERE r.organization_id = NEW.organization_id
    AND (r.id = NEW.record_id
         OR (r.kind = 'digital_asset' AND r.represents_id = NEW.record_id));
  IF hidden IS NULL THEN
    RETURN NULL;
  END IF;
  DELETE FROM public.public_search_documents d
  WHERE d.organization_id = NEW.organization_id AND d.record_id = ANY (hidden);
  IF NOT EXISTS (SELECT 1 FROM public.oai_datestamps h
                 WHERE h.organization_id = NEW.organization_id
                   AND h.record_id = ANY (hidden) AND NOT h.deleted) THEN
    RETURN NULL;
  END IF;
  WITH stamps AS (
    SELECT d.site_id,
           greatest(date_trunc('milliseconds', clock_timestamp()),
                    max(d.stamp) + interval '1 millisecond') AS at
    FROM public.oai_datestamps d
    WHERE d.organization_id = NEW.organization_id
      AND d.site_id IN (SELECT h.site_id FROM public.oai_datestamps h
                        WHERE h.organization_id = NEW.organization_id
                          AND h.record_id = ANY (hidden) AND NOT h.deleted)
    GROUP BY d.site_id
  )
  UPDATE public.oai_datestamps d
  SET deleted = true, stamp = s.at
  FROM stamps s
  WHERE d.organization_id = NEW.organization_id AND d.site_id = s.site_id
    AND d.record_id = ANY (hidden) AND NOT d.deleted;
  RETURN NULL;
END
$$;

CREATE TRIGGER record_nagpra_marks_drop_public
  AFTER INSERT ON public.record_nagpra_marks
  FOR EACH ROW EXECUTE FUNCTION public.record_nagpra_marks_drop_public();
ALTER TABLE public.record_nagpra_marks ENABLE ALWAYS TRIGGER record_nagpra_marks_drop_public;
