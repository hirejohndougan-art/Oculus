-- Show a published record on more than one site (T-122, D-288; D-075's
-- "Show on these sites", D-080's hook). Numbered 0298: 0276 to 0297 are
-- reserved by other branches (SPRINT.md). The runner allows gaps but refuses
-- a file that sorts before one already applied (out_of_order), so a branch
-- with a lower number that merges after this one renumbers its files.
--
-- record_site_showings: one row per (record, site) where a published record
-- shows besides its home site. Only sites of the record's own organization
-- (a site of another organization takes a share, D-074, D-111). The home
-- site is never a row: a published record always shows there.
--
-- The database holds the rules that keep a record off every site it isn't
-- shown on, whoever writes:
--   - a row is added only while its record is published, on a home site,
--     and the row's site isn't that home site (read FOR SHARE, so a
--     withdrawal or a move in flight waits for the insert, or the insert
--     for it);
--   - a row never changes (shown and stopped are an INSERT and a DELETE);
--   - every row of a record goes when its state changes (withdrawn, sent
--     back, or published again) or its home site changes, so withdrawing
--     takes it off every site at once and publishing again shows it at home
--     only, until someone chooses the other sites again;
--   - rows go with their record (ON DELETE CASCADE).
-- And record_public_on_site, which every public read goes through (0017's
-- snapshot, the files, contents, names, map, pages and exhibits, the
-- background pass's counts, OAI-PMH datestamps and search index), now says
-- yes for a published record on its home site or on a site it has a row
-- for, and no everywhere else.
--
-- record_site_showing_events: what was shown and stopped, by whom and when;
-- an end the database made (withdrawn, moved) has no actor. Append-only.
--
-- The writer has INSERT and DELETE on the rows and INSERT on the log
-- (roles.ts). Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.record_site_showings (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  site_id uuid NOT NULL,
  shown_by uuid NOT NULL REFERENCES public.users (id),
  shown_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id, site_id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

-- What a site shows of other sites' records.
CREATE INDEX record_site_showings_site
  ON public.record_site_showings (organization_id, site_id, shown_at DESC, record_id);

CREATE FUNCTION public.record_site_showings_check() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  home uuid;
  state text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A record''s showing on a site never changes; stop it and show it again.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_site_showings_identity';
  END IF;
  IF NEW.shown_at < now() OR NEW.shown_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A showing is stamped when it is made.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'record_site_showings_now';
  END IF;
  -- FOR SHARE: a withdrawal or move (an UPDATE of the row) waits for this
  -- transaction, and this read waits for one in flight and sees its result.
  SELECT r.site_id, r.workflow_state INTO home, state FROM public.records r
    WHERE r.organization_id = NEW.organization_id AND r.id = NEW.record_id FOR SHARE;
  IF state IS DISTINCT FROM 'published' OR home IS NULL THEN
    RAISE EXCEPTION 'Only a published record on a site is shown on other sites.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_site_showings_published';
  END IF;
  IF home = NEW.site_id THEN
    RAISE EXCEPTION 'A record always shows on its home site.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_site_showings_not_home';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER record_site_showings_check
  BEFORE INSERT OR UPDATE ON public.record_site_showings
  FOR EACH ROW EXECUTE FUNCTION public.record_site_showings_check();

CREATE TABLE public.record_site_showing_events (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  record_id uuid NOT NULL,
  site_id uuid NOT NULL,
  -- shown and stopped by a person; ended by the database (the record was
  -- withdrawn, sent back, published again or moved).
  action text NOT NULL CHECK (action IN ('shown', 'stopped', 'ended')),
  actor_id uuid REFERENCES public.users (id),
  CHECK ((actor_id IS NULL) = (action = 'ended')),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX record_site_showing_events_record
  ON public.record_site_showing_events (organization_id, record_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.record_site_showing_events_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'record_site_showing_events_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER record_site_showing_events_check_new
  BEFORE INSERT ON public.record_site_showing_events
  FOR EACH ROW EXECUTE FUNCTION public.record_site_showing_events_check_new();

CREATE FUNCTION public.record_site_showing_events_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'record_site_showing_events_append_only';
END
$$;

CREATE TRIGGER record_site_showing_events_append_only
  BEFORE UPDATE OR DELETE ON public.record_site_showing_events
  FOR EACH ROW EXECUTE FUNCTION public.record_site_showing_events_append_only();

CREATE TRIGGER record_site_showing_events_no_truncate
  BEFORE TRUNCATE ON public.record_site_showing_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.record_site_showing_events_append_only();

-- A record's showings end when its state or its home site changes. The
-- writer may delete them and add to the log (roles.ts), so no SECURITY
-- DEFINER is needed: whoever changes a record is the writer.
CREATE FUNCTION public.record_site_showings_follow_record() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.workflow_state IS DISTINCT FROM OLD.workflow_state
     OR NEW.site_id IS DISTINCT FROM OLD.site_id
  THEN
    WITH gone AS (
      DELETE FROM public.record_site_showings
        WHERE organization_id = NEW.organization_id AND record_id = NEW.id
        RETURNING organization_id, record_id, site_id
    )
    INSERT INTO public.record_site_showing_events
      (organization_id, id, record_id, site_id, action, actor_id)
    SELECT g.organization_id, gen_random_uuid(), g.record_id, g.site_id, 'ended', NULL
    FROM gone g;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER zzzz_records_site_showings_follow AFTER UPDATE OF workflow_state, site_id
  ON public.records
  FOR EACH ROW EXECUTE FUNCTION public.record_site_showings_follow_record();

ALTER TABLE public.record_site_showings ENABLE ALWAYS TRIGGER record_site_showings_check;
ALTER TABLE public.record_site_showing_events ENABLE ALWAYS TRIGGER record_site_showing_events_check_new;
ALTER TABLE public.record_site_showing_events ENABLE ALWAYS TRIGGER record_site_showing_events_append_only;
ALTER TABLE public.record_site_showing_events ENABLE ALWAYS TRIGGER record_site_showing_events_no_truncate;
ALTER TABLE public.records ENABLE ALWAYS TRIGGER zzzz_records_site_showings_follow;

-- Whether record r is public on site s: published, on a home site, and s is
-- that home site or a site the record is shown on (D-288). A record on no
-- site is never public. Shares into another organization's site stay out of
-- this function (D-111): they are read through shared_record_home.
CREATE OR REPLACE FUNCTION public.record_public_on_site(r public.records, s uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT r.workflow_state = 'published' AND r.site_id IS NOT NULL
    AND (r.site_id = s
         OR EXISTS (SELECT 1 FROM public.record_site_showings w
                    WHERE w.organization_id = r.organization_id AND w.record_id = r.id
                      AND w.site_id = s))
$$;
