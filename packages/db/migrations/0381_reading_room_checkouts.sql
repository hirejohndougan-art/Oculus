-- Reading-room requests and checkouts (T-198b, D-352; core:
-- researchers.ts; db: researchers.ts; service: researchers.ts).
--
-- STAFF ONLY: what a named person asked to see. The public reader (D-080)
-- has no privilege here and nothing public reads this table. Who may read
-- or change a checkout is the service's check (researchers.view and
-- researchers.edit for the whole catalog of the reading room's site, and
-- records.view on the record asked for); the database holds what is
-- always true.
--
-- reading_room_checkouts: one row per thing a researcher asked for (a box,
-- folder or item: a record), the core Checkout as `definition`, never
-- changed. What happened to it is `status`: requested, then out (checked
-- out to the researcher) and returned (checked back in), or cancelled
-- before it went out. Each time is stamped here, once, when the status
-- moves on; no other move is allowed. A record is out to one researcher at
-- a time. Deleted with its researcher (on request, D-344); a record a
-- checkout names isn't deleted (record deletion says so first).
--
-- researcher_events gains the kinds for these changes (the change log
-- still names no one, D-344).

CREATE TABLE public.reading_room_checkouts (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  researcher_id uuid NOT NULL GENERATED ALWAYS AS ((definition ->> 'researcherId')::uuid) STORED,
  site_id uuid NOT NULL GENERATED ALWAYS AS ((definition ->> 'siteId')::uuid) STORED,
  record_id uuid NOT NULL GENERATED ALWAYS AS ((definition ->> 'recordId')::uuid) STORED,
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'out', 'returned', 'cancelled')),
  out_at timestamptz,
  returned_at timestamptz,
  cancelled_at timestamptz,
  created_by uuid NOT NULL REFERENCES public.users (id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.users (id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT reading_room_checkouts_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text),
  CONSTRAINT reading_room_checkouts_times CHECK (
    (status = 'requested' AND out_at IS NULL AND returned_at IS NULL AND cancelled_at IS NULL)
    OR (status = 'out' AND out_at IS NOT NULL AND returned_at IS NULL AND cancelled_at IS NULL)
    OR (status = 'returned' AND out_at IS NOT NULL AND returned_at IS NOT NULL
        AND cancelled_at IS NULL)
    OR (status = 'cancelled' AND out_at IS NULL AND returned_at IS NULL
        AND cancelled_at IS NOT NULL)),
  FOREIGN KEY (organization_id, researcher_id)
    REFERENCES public.researchers (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

-- A record is out to one researcher at a time.
CREATE UNIQUE INDEX reading_room_checkouts_one_out
  ON public.reading_room_checkouts (organization_id, record_id) WHERE status = 'out';
CREATE INDEX reading_room_checkouts_site
  ON public.reading_room_checkouts (organization_id, site_id, status);
CREATE INDEX reading_room_checkouts_researcher
  ON public.reading_room_checkouts (organization_id, researcher_id);
CREATE INDEX reading_room_checkouts_record
  ON public.reading_room_checkouts (organization_id, record_id);

-- Made as requested; then only requested → out, requested → cancelled and
-- out → returned, each time stamped here; the definition, who made it and
-- when never change.
CREATE FUNCTION public.reading_room_checkouts_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.status := 'requested';
    NEW.out_at := NULL;
    NEW.returned_at := NULL;
    NEW.cancelled_at := NULL;
    NEW.created_at := clock_timestamp();
    NEW.updated_by := NEW.created_by;
    NEW.updated_at := NEW.created_at;
    RETURN NEW;
  END IF;
  IF NEW.organization_id <> OLD.organization_id OR NEW.id <> OLD.id
     OR NEW.definition <> OLD.definition OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'A checkout keeps what was asked for.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'reading_room_checkouts_kept';
  END IF;
  IF OLD.status = 'requested' AND NEW.status = 'out' THEN
    NEW.out_at := clock_timestamp();
  ELSIF OLD.status = 'requested' AND NEW.status = 'cancelled' THEN
    NEW.cancelled_at := clock_timestamp();
  ELSIF OLD.status = 'out' AND NEW.status = 'returned' THEN
    NEW.out_at := OLD.out_at;
    NEW.returned_at := clock_timestamp();
  ELSE
    RAISE EXCEPTION 'A checkout goes from requested to out or cancelled, and from out to returned.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'reading_room_checkouts_steps';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER reading_room_checkouts_guard
  BEFORE INSERT OR UPDATE ON public.reading_room_checkouts
  FOR EACH ROW EXECUTE FUNCTION public.reading_room_checkouts_guard();
ALTER TABLE public.reading_room_checkouts ENABLE ALWAYS TRIGGER reading_room_checkouts_guard;

ALTER TABLE public.researcher_events DROP CONSTRAINT researcher_events_kind_check;
ALTER TABLE public.researcher_events ADD CONSTRAINT researcher_events_kind_check
  CHECK (kind IN ('created', 'changed', 'deleted', 'visit_added', 'visit_removed',
                  'requested', 'checked_out', 'returned', 'request_cancelled'));
