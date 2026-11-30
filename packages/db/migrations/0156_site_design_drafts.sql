-- A site's design kept as a draft until published (T-084b, D-149).
-- Numbered 0156, reserved in docs/SPRINT.md above every number held on
-- other branches.
--
-- site_design_drafts: at most one draft per site and part of its design
-- (`theme` today: the chosen theme and the site's adjustments, as
-- site_themes holds them; menus, pages, page templates and the header and
-- footer join with T-084c to T-084f). `document` is checked whole by the
-- service before it is written, as the live part's own check does.
-- `based_on` is the live part's version the draft started from (0: none
-- yet), so publishing refuses a draft whose live part changed meanwhile.
-- `version` counts the draft's own saves (1 on insert, then +1 each time,
-- by trigger). Publishing copies each part into its live table and deletes
-- the drafts; discarding deletes them. The public pages never read a draft.
--
-- site_design_publications: the change log of publishing and discarding,
-- append-only as people_events (0020): who, which site, which parts and
-- when. The parts' contents are in their own tables (site_themes) and the
-- draft rows go.
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_design_drafts (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  part text NOT NULL CONSTRAINT site_design_drafts_part_known
    CHECK (part IN ('theme', 'menus', 'pages', 'page_templates', 'header_footer')),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  based_on integer NOT NULL CHECK (based_on >= 0),
  version integer NOT NULL CHECK (version >= 1),
  changed_by uuid NOT NULL REFERENCES public.users (id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, site_id, part),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

-- A new draft is version 1; every save is the next version and is stamped
-- now; its site, part and starting point never change.
CREATE FUNCTION public.site_design_drafts_step() RETURNS trigger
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
      RAISE EXCEPTION 'A new draft is version 1.'
        USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'site_design_drafts_version';
    END IF;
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

CREATE TRIGGER site_design_drafts_step BEFORE INSERT OR UPDATE ON public.site_design_drafts
  FOR EACH ROW EXECUTE FUNCTION public.site_design_drafts_step();

CREATE TABLE public.site_design_publications (
  organization_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL REFERENCES public.users (id),
  site_id uuid NOT NULL,
  action text NOT NULL CONSTRAINT site_design_publications_action_known
    CHECK (action IN ('published', 'discarded')),
  parts text[] NOT NULL CONSTRAINT site_design_publications_parts_known
    CHECK (cardinality(parts) >= 1
           AND parts <@ ARRAY['theme', 'menus', 'pages', 'page_templates', 'header_footer']),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_design_publications_time
  ON public.site_design_publications (organization_id, occurred_at DESC, id DESC);

CREATE FUNCTION public.site_design_publications_check_new() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NEW.occurred_at < now() OR NEW.occurred_at > clock_timestamp() THEN
    RAISE EXCEPTION 'A change is logged when it is made.'
      USING ERRCODE = 'integrity_constraint_violation',
            CONSTRAINT = 'site_design_publications_now';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER site_design_publications_check_new
  BEFORE INSERT ON public.site_design_publications
  FOR EACH ROW EXECUTE FUNCTION public.site_design_publications_check_new();

CREATE FUNCTION public.site_design_publications_append_only() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'The change log is never changed or emptied.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'site_design_publications_append_only';
END
$$;

CREATE TRIGGER site_design_publications_append_only
  BEFORE UPDATE OR DELETE ON public.site_design_publications
  FOR EACH ROW EXECUTE FUNCTION public.site_design_publications_append_only();

CREATE TRIGGER site_design_publications_no_truncate
  BEFORE TRUNCATE ON public.site_design_publications
  FOR EACH STATEMENT EXECUTE FUNCTION public.site_design_publications_append_only();

ALTER TABLE public.site_design_drafts ENABLE ALWAYS TRIGGER site_design_drafts_step;
ALTER TABLE public.site_design_publications ENABLE ALWAYS TRIGGER site_design_publications_check_new;
ALTER TABLE public.site_design_publications ENABLE ALWAYS TRIGGER site_design_publications_append_only;
ALTER TABLE public.site_design_publications ENABLE ALWAYS TRIGGER site_design_publications_no_truncate;
