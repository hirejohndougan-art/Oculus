-- Collection management events (T-159a, D-331; core: collection-events.ts).
-- Numbered 0334 (built as 0330): above main's highest and every number
-- reserved in SPRINT.md when it merged.
--
-- STAFF ONLY: events name who did what and hold notes. The public reader
-- (D-080) has no privilege here, and nothing public reads it.
--
-- One row per event, the core CollectionEvent as `definition`, checked by
-- core before it is written; its record and agent generated from it, with
-- foreign keys (a record with events, or an agent named by one, can't be
-- deleted). Insert only: an event is never changed or deleted; a mistake is
-- put right by a later event naming it in `corrects` (same organization
-- and record, by the foreign key). Who wrote it down and when are stamped
-- here, at the database's time.

CREATE TABLE public.collection_events (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  record_id uuid NOT NULL GENERATED ALWAYS AS ((definition ->> 'recordId')::uuid) STORED,
  agent_id uuid GENERATED ALWAYS AS ((definition ->> 'agentId')::uuid) STORED,
  corrects uuid GENERATED ALWAYS AS ((definition ->> 'corrects')::uuid) STORED,
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT collection_events_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id),
  FOREIGN KEY (organization_id, agent_id) REFERENCES public.records (organization_id, id),
  FOREIGN KEY (organization_id, corrects) REFERENCES public.collection_events (organization_id, id)
);

CREATE INDEX collection_events_record ON public.collection_events (organization_id, record_id);
CREATE INDEX collection_events_agent ON public.collection_events (organization_id, agent_id)
  WHERE agent_id IS NOT NULL;

-- Written down now, at the database's time, whatever the insert says.
CREATE FUNCTION public.collection_events_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER collection_events_guard BEFORE INSERT ON public.collection_events
  FOR EACH ROW EXECUTE FUNCTION public.collection_events_guard();
ALTER TABLE public.collection_events ENABLE ALWAYS TRIGGER collection_events_guard;
