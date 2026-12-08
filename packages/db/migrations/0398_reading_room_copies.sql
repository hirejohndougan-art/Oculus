-- Copies made in the reading room (T-198c, D-362; core: researchers.ts; built as 0396, numbered 0398 at the merge: main reached 0397 first)
-- db: researchers.ts; service: researchers.ts).
--
-- STAFF ONLY: what a named person copied. The public reader (D-080) has no
-- privilege here and nothing public reads this table. Who may read or add
-- an entry is the service's check (researchers.view and researchers.edit
-- for the whole catalog of the reading room's site, and records.view on the
-- record copied); the database holds what is always true.
--
-- reading_room_copies: one row per entry (photos, scans or photocopies of
-- one record, taken by the researcher or made by staff to order), the core
-- copies entry as `definition`. Only ever added: the row is its own change
-- log (who recorded it, when). Deleted with its researcher (on request,
-- D-344); a record an entry names isn't deleted (record deletion says so
-- first, as for requests, D-352).

CREATE TABLE public.reading_room_copies (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  researcher_id uuid NOT NULL GENERATED ALWAYS AS ((definition ->> 'researcherId')::uuid) STORED,
  site_id uuid NOT NULL GENERATED ALWAYS AS ((definition ->> 'siteId')::uuid) STORED,
  record_id uuid NOT NULL GENERATED ALWAYS AS ((definition ->> 'recordId')::uuid) STORED,
  recorded_by uuid NOT NULL REFERENCES public.users (id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  CONSTRAINT reading_room_copies_identity CHECK (
    definition ->> 'id' = id::text AND definition ->> 'organizationId' = organization_id::text),
  CONSTRAINT reading_room_copies_count CHECK (
    jsonb_typeof(definition -> 'count') = 'number'
    AND (definition ->> 'count') ~ '^[1-9][0-9]{0,4}$'
    AND (definition ->> 'count')::integer <= 10000),
  FOREIGN KEY (organization_id, researcher_id)
    REFERENCES public.researchers (organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id),
  FOREIGN KEY (organization_id, record_id) REFERENCES public.records (organization_id, id)
);

CREATE INDEX reading_room_copies_researcher
  ON public.reading_room_copies (organization_id, researcher_id);
CREATE INDEX reading_room_copies_record
  ON public.reading_room_copies (organization_id, record_id);
CREATE INDEX reading_room_copies_site
  ON public.reading_room_copies (organization_id, site_id);

-- Only ever added; the time is the database's.
CREATE FUNCTION public.reading_room_copies_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'A copies entry is never changed.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'reading_room_copies_kept';
  END IF;
  NEW.recorded_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER reading_room_copies_guard
  BEFORE INSERT OR UPDATE ON public.reading_room_copies
  FOR EACH ROW EXECUTE FUNCTION public.reading_room_copies_guard();
ALTER TABLE public.reading_room_copies ENABLE ALWAYS TRIGGER reading_room_copies_guard;
