-- Saved reports (T-143b, D-326; E3). Built as 0322 and renumbered 0327 at the merge (G5 merged 0322 first; 0325 to 0326 are
-- reserved or used by other branches (SPRINT.md).
--
-- saved_reports: a custom report's definition (T-143a, D-296: checked by
-- core's validateReportDefinition before it is stored) under a name, kept by
-- the person who made it. `shared_site_id` NULL: only its owner sees it; a
-- site: the staff who see every record of that site see and run it too.
-- Running one reads what the runner may read, never what its owner may
-- (D-296), so sharing a report shares its definition only. Only the owner
-- changes or deletes it; `version` counts the owner's saves.
--
-- Separation (D-019, D-060): keyed (organization_id, id); the site by a
-- composite foreign key to the organization's own sites. An owner whose
-- account is deleted takes their reports with them.
--
-- The writer may INSERT, UPDATE and DELETE (roles.ts). Every trigger here
-- is ENABLE ALWAYS (D-067).

CREATE TABLE public.saved_reports (
  organization_id uuid NOT NULL REFERENCES public.organizations (id),
  id uuid NOT NULL CONSTRAINT saved_reports_id_v4
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  owner_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  shared_site_id uuid,
  name text NOT NULL CONSTRAINT saved_reports_name_shape
    CHECK (char_length(name) BETWEEN 1 AND 200 AND name !~ '[\x01-\x1f\x7f]'),
  definition jsonb NOT NULL CONSTRAINT saved_reports_definition_shape
    CHECK (jsonb_typeof(definition) = 'object' AND octet_length(definition::text) <= 65536),
  version integer NOT NULL CONSTRAINT saved_reports_version_range CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, shared_site_id)
    REFERENCES public.sites (organization_id, id) ON DELETE SET NULL (shared_site_id)
);

CREATE INDEX saved_reports_owner ON public.saved_reports (organization_id, owner_id);
CREATE INDEX saved_reports_site ON public.saved_reports (organization_id, shared_site_id)
  WHERE shared_site_id IS NOT NULL;

CREATE FUNCTION public.saved_reports_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.organization_id, NEW.id, NEW.owner_id, NEW.created_at)
     IS DISTINCT FROM (OLD.organization_id, OLD.id, OLD.owner_id, OLD.created_at) THEN
    RAISE EXCEPTION 'A saved report keeps its organization, ID, owner and creation time.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'saved_reports_identity';
  END IF;
  IF NEW.version <> OLD.version + 1
     AND NOT (NEW.version = OLD.version AND NEW.shared_site_id IS NULL
              AND OLD.shared_site_id IS NOT NULL AND NEW.name = OLD.name
              AND NEW.definition = OLD.definition) THEN
    RAISE EXCEPTION 'Each save of a report is its next version.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'saved_reports_version';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER saved_reports_guard BEFORE UPDATE ON public.saved_reports
  FOR EACH ROW EXECUTE FUNCTION public.saved_reports_guard();
ALTER TABLE public.saved_reports ENABLE ALWAYS TRIGGER saved_reports_guard;
