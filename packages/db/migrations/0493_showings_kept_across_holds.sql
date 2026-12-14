-- Showings kept across the access-holds pass's own withdraw and republish
-- (S-232, D-487; T-122, D-288; T-034f, D-123). Numbered 0493 (N10's range,
-- SPRINT.md round 3).
--
-- 1. A row names its record's home site. record_site_showings gains
--    home_site_id, which the insert check sets from the record it reads FOR
--    SHARE (whatever the writer gave), and record_public_on_site now asks
--    that the row's home site is the record's home site now. So a row a
--    move left behind (a direct writer at REPEATABLE READ or SERIALIZABLE
--    whose trigger's older snapshot missed an insert, D-288's review) shows
--    the record nowhere: the record's new home never matches it.
--
-- 2. Withdrawing keeps a copy. When a record goes from published to
--    withdrawn on the same home site, the trigger that ends its showings
--    (0298) first copies them to record_site_showings_held, with who chose
--    each and its home site. Any other change of state or of home site (a
--    person publishing it again, sending it back to draft, moving it) drops
--    the copy, as before nothing of it shows anywhere while it is withdrawn
--    (record_public_on_site asks for published). Only the access-holds pass
--    ever reads the copy: when it publishes again a record whose newest
--    version is its own withdrawal (D-123), it reads the copy before the
--    change of state (which drops it) and puts the rows back afterwards, in
--    the same transaction, each logged as `restored` with no actor. So a
--    record the pass withdrew and published again comes back on the sites
--    its publishers chose, and a person's withdrawal still ends them for
--    good (D-288: a later publisher never puts it back on sites they didn't
--    choose). A person who wants it off a site after all stops it there.
--
-- Every trigger here stays ENABLE ALWAYS (D-067). The writer gets INSERT and
-- DELETE on the copy (roles.ts).

-- 1. home_site_id.
ALTER TABLE public.record_site_showings ADD COLUMN home_site_id uuid;

ALTER TABLE public.record_site_showings DISABLE TRIGGER record_site_showings_check;
UPDATE public.record_site_showings w SET home_site_id = r.site_id
  FROM public.records r
  WHERE r.organization_id = w.organization_id AND r.id = w.record_id;
-- A row whose record is on no site can't be (0298's check); were one there,
-- it shows nothing, so it goes.
DELETE FROM public.record_site_showings WHERE home_site_id IS NULL;
ALTER TABLE public.record_site_showings ENABLE ALWAYS TRIGGER record_site_showings_check;

ALTER TABLE public.record_site_showings
  ALTER COLUMN home_site_id SET NOT NULL,
  ADD CONSTRAINT record_site_showings_home_site
    FOREIGN KEY (organization_id, home_site_id) REFERENCES public.sites (organization_id, id);

CREATE OR REPLACE FUNCTION public.record_site_showings_check() RETURNS trigger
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
  -- S-232: the row names the home site it was chosen from, read here.
  NEW.home_site_id := home;
  RETURN NEW;
END
$$;

-- 2. The copy kept while a record is withdrawn.
CREATE TABLE public.record_site_showings_held (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  site_id uuid NOT NULL,
  home_site_id uuid NOT NULL,
  shown_by uuid NOT NULL REFERENCES public.users (id),
  held_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id, site_id),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  FOREIGN KEY (organization_id, home_site_id) REFERENCES public.sites (organization_id, id),
  CHECK (site_id <> home_site_id)
);

-- `restored`: put back by the access-holds pass, no actor (as `ended`).
ALTER TABLE public.record_site_showing_events
  DROP CONSTRAINT record_site_showing_events_action_check,
  DROP CONSTRAINT record_site_showing_events_check,
  ADD CONSTRAINT record_site_showing_events_action_check
    CHECK (action IN ('shown', 'stopped', 'ended', 'restored')),
  ADD CONSTRAINT record_site_showing_events_actor_check
    CHECK ((actor_id IS NULL) = (action IN ('ended', 'restored')));

CREATE OR REPLACE FUNCTION public.record_site_showings_follow_record() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.workflow_state IS DISTINCT FROM OLD.workflow_state
     OR NEW.site_id IS DISTINCT FROM OLD.site_id
  THEN
    -- Any change of state or home drops a copy an earlier withdrawal kept.
    DELETE FROM public.record_site_showings_held
      WHERE organization_id = NEW.organization_id AND record_id = NEW.id;
    -- Withdrawn from published, same home: keep a copy (only the
    -- access-holds pass puts it back, S-232).
    IF OLD.workflow_state = 'published' AND NEW.workflow_state = 'withdrawn'
       AND NEW.site_id IS NOT DISTINCT FROM OLD.site_id
    THEN
      INSERT INTO public.record_site_showings_held
        (organization_id, record_id, site_id, home_site_id, shown_by)
      SELECT w.organization_id, w.record_id, w.site_id, w.home_site_id, w.shown_by
      FROM public.record_site_showings w
      WHERE w.organization_id = NEW.organization_id AND w.record_id = NEW.id
        AND w.home_site_id = OLD.site_id;
    END IF;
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

-- Whether record r is public on site s (D-288, D-486): published, on a home
-- site, and s is that home site, or a site it has a row for made from that
-- home, or (a scan) a site its item, on the same home, has such a row for.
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
$$;
