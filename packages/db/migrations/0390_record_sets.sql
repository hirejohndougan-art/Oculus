-- Saved sets of records (T-147a, D-353; core: record-sets.ts). Numbered 0390
-- (built as 0380, then 0382; others merged past each first): above main's highest and every reservation.
--
-- record_sets: a named list of records under its owner, kept as saved
-- reports are (0327, D-326): `shared_site_id` NULL, only its owner sees it;
-- a site, the staff who see every record of that site see it too. A reader
-- only ever sees the records of it they may view (the service filters them),
-- so sharing a set shares a list, never its owner's view. Only the owner
-- changes or deletes it; `version` counts the owner's saves.
--
-- `definition` is core's RecordSetContents: an optional description, the
-- search it came from, and the record IDs (at most 5,000). No foreign key to
-- the records: a set is a working list, and a record deleted later simply
-- stops showing in it.
--
-- STAFF ONLY: nothing public reads this table. The writer may INSERT, UPDATE
-- and DELETE (roles.ts). Every trigger here is ENABLE ALWAYS (D-067).

CREATE TABLE public.record_sets (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT record_sets_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  owner_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  shared_site_id uuid,
  name text NOT NULL CONSTRAINT record_sets_name_shape
    CHECK (char_length(name) BETWEEN 1 AND 200 AND name !~ '[\x01-\x1f\x7f]'),
  definition jsonb NOT NULL CONSTRAINT record_sets_definition_shape
    CHECK (jsonb_typeof(definition) = 'object'
           AND jsonb_typeof(definition -> 'recordIds') = 'array'
           AND jsonb_array_length(definition -> 'recordIds') <= 5000
           AND octet_length(definition::text) <= 262144),
  version integer NOT NULL CONSTRAINT record_sets_version_range CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, shared_site_id)
    REFERENCES public.sites (organization_id, id) ON DELETE SET NULL (shared_site_id)
);

CREATE INDEX record_sets_owner ON public.record_sets (organization_id, owner_id);
CREATE INDEX record_sets_site ON public.record_sets (organization_id, shared_site_id)
  WHERE shared_site_id IS NOT NULL;

CREATE FUNCTION public.record_sets_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.organization_id, NEW.id, NEW.owner_id, NEW.created_at)
     IS DISTINCT FROM (OLD.organization_id, OLD.id, OLD.owner_id, OLD.created_at) THEN
    RAISE EXCEPTION 'A set keeps its organization, ID, owner and creation time.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'record_sets_identity';
  END IF;
  IF NEW.version <> OLD.version + 1
     AND NOT (NEW.version = OLD.version AND NEW.shared_site_id IS NULL
              AND OLD.shared_site_id IS NOT NULL AND NEW.name = OLD.name
              AND NEW.definition = OLD.definition) THEN
    RAISE EXCEPTION 'Each save of a set is its next version.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'record_sets_version';
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE TRIGGER record_sets_guard BEFORE UPDATE ON public.record_sets
  FOR EACH ROW EXECUTE FUNCTION public.record_sets_guard();
ALTER TABLE public.record_sets ENABLE ALWAYS TRIGGER record_sets_guard;
