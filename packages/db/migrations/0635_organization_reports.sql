-- Reports that belong to the organization (S-489, D-643), beside 0327's
-- per-person ones.
--
-- saved_reports.owner_id NULL: the organization's own report. Every staff
-- member who may view records sees it; those who may change the
-- organization's definitions change or delete it (the service checks). It is
-- never shared with one site only, and no account's deletion takes it.
--
-- starter_key: which ready-made report of a collection profile (D-481,
-- core's STARTER_REPORTS) it was added as, so adding the profile again never
-- adds it twice, whatever it is called by then. Only an organization's
-- report has one. Like the owner, it never changes.

ALTER TABLE public.saved_reports ALTER COLUMN owner_id DROP NOT NULL;
ALTER TABLE public.saved_reports
  ADD COLUMN starter_key text CONSTRAINT saved_reports_starter_key_shape
    CHECK (starter_key ~ '^[a-z][a-z0-9-]{0,63}$'),
  ADD CONSTRAINT saved_reports_organization_shape CHECK (
    CASE WHEN owner_id IS NULL THEN shared_site_id IS NULL ELSE starter_key IS NULL END);

CREATE UNIQUE INDEX saved_reports_starter ON public.saved_reports (organization_id, starter_key)
  WHERE starter_key IS NOT NULL;

CREATE OR REPLACE FUNCTION public.saved_reports_guard() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF (NEW.organization_id, NEW.id, NEW.owner_id, NEW.created_at, NEW.starter_key)
     IS DISTINCT FROM (OLD.organization_id, OLD.id, OLD.owner_id, OLD.created_at, OLD.starter_key) THEN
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
