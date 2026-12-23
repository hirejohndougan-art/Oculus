-- What a record needs to be kept safe (S-632, D-671, on 0680; Spectrum 5.1's
-- condition checking; core: `@oculus/core/care-tasks`; service:
-- care-needs.ts): its hazards, how it is handled, packed, stored and shown,
-- and the day its condition is next to be checked.
--
-- STAFF ONLY: it says what is fragile, dangerous or worth stealing. The
-- public reader (D-080) has no privilege here and nothing public reads it.
--
-- One row per saved version, the newest the current one, the older ones the
-- change log. Insert only; a deleted record's go with it, as its position
-- does (0628): the foreign key's own delete is the only one let through.

CREATE TABLE public.record_care_needs (
  organization_id uuid NOT NULL,
  record_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  hazards text NOT NULL DEFAULT '' CHECK (char_length(hazards) <= 2000),
  handling text NOT NULL DEFAULT '' CHECK (char_length(handling) <= 2000),
  packing text NOT NULL DEFAULT '' CHECK (char_length(packing) <= 2000),
  storage text NOT NULL DEFAULT '' CHECK (char_length(storage) <= 2000),
  display text NOT NULL DEFAULT '' CHECK (char_length(display) <= 2000),
  next_check_on date,
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, record_id, version),
  FOREIGN KEY (organization_id, record_id)
    REFERENCES public.records (organization_id, id) ON DELETE CASCADE
);

CREATE INDEX record_care_needs_next_check
  ON public.record_care_needs (organization_id, next_check_on) WHERE next_check_on IS NOT NULL;

CREATE FUNCTION public.record_care_needs_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.saved_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' AND NOT EXISTS (
    SELECT 1 FROM public.records r
    WHERE r.organization_id = OLD.organization_id AND r.id = OLD.record_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'What a record needs is saved as a new version, never changed or deleted.'
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'record_care_needs_kept';
END
$$;

CREATE TRIGGER record_care_needs_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.record_care_needs
  FOR EACH ROW EXECUTE FUNCTION public.record_care_needs_guard();
ALTER TABLE public.record_care_needs ENABLE ALWAYS TRIGGER record_care_needs_guard;
CREATE TRIGGER record_care_needs_no_truncate BEFORE TRUNCATE ON public.record_care_needs
  FOR EACH STATEMENT EXECUTE FUNCTION public.append_only_guard();
ALTER TABLE public.record_care_needs ENABLE ALWAYS TRIGGER record_care_needs_no_truncate;
