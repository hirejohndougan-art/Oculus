-- A design draft's version is never one an earlier draft had (S-1459a).
--
-- A new draft of a site's theme, menus, pages, fields or header and footer
-- was version 1 again after the last one was published or thrown away
-- (0156), so someone who had read the old draft's version 1 could save over
-- a newer draft that was at 1 too, unseen.
--
-- site_design_draft_versions keeps the last version a deleted draft had, per
-- site and part. The next draft goes on from there: its version is set by
-- the trigger, whatever is asked for. A draft made while the last one is
-- being deleted could still miss that version; it is refused, to be tried
-- again (the service does).

CREATE TABLE public.site_design_draft_versions (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  part text NOT NULL,
  last_version integer NOT NULL CHECK (last_version >= 1),
  PRIMARY KEY (organization_id, site_id, part),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE OR REPLACE FUNCTION public.site_design_drafts_step() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.changed_at < now() OR NEW.changed_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A draft is stamped when it is saved.'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_design_drafts_now';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.version <> 1 THEN
      RAISE EXCEPTION 'A new draft is version 1, or the next after the last one.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_design_drafts_version';
    END IF;
    NEW.version := 1 + coalesce((
      SELECT v.last_version FROM public.site_design_draft_versions v
      WHERE v.organization_id = NEW.organization_id AND v.site_id = NEW.site_id
        AND v.part = NEW.part), 0);
  ELSE
    IF NEW.organization_id <> OLD.organization_id OR NEW.site_id <> OLD.site_id
       OR NEW.part <> OLD.part OR NEW.based_on <> OLD.based_on THEN
      RAISE EXCEPTION 'A draft keeps its site, part and starting point.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_design_drafts_identity';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Every save of a draft is its next version.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_design_drafts_version';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION public.site_design_drafts_remember() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO public.site_design_draft_versions AS v
      (organization_id, site_id, part, last_version)
    VALUES (OLD.organization_id, OLD.site_id, OLD.part, OLD.version)
    ON CONFLICT (organization_id, site_id, part) DO UPDATE
      SET last_version = greatest(v.last_version, EXCLUDED.last_version);
  ELSIF EXISTS (
    SELECT 1 FROM public.site_design_draft_versions v
    WHERE v.organization_id = NEW.organization_id AND v.site_id = NEW.site_id
      AND v.part = NEW.part AND v.last_version >= NEW.version) THEN
    RAISE EXCEPTION 'The last draft was being published or thrown away at the same moment.'
      USING ERRCODE = 'serialization_failure';
  END IF;
  RETURN NULL;
END
$$;

CREATE TRIGGER site_design_drafts_remember AFTER INSERT OR DELETE ON public.site_design_drafts
  FOR EACH ROW EXECUTE FUNCTION public.site_design_drafts_remember();
ALTER TABLE public.site_design_drafts ENABLE ALWAYS TRIGGER site_design_drafts_remember;
