-- The page builder's library (T-131l, D-511). Renumbered 0562 by train-M3-8 (built as 0513), in N13's
-- round 3 range (docs/SPRINT.md).
--
-- site_builder_templates: a site's saved sections and pages, each a name, a
-- kind (a section, or a whole page) and a builder layout (core's
-- builder-layout.ts), checked by core before it is written and again when
-- read. Staff only: the public host never reads it, and nothing in it is
-- drawn until someone inserts it into a page and that page is published.
-- Saved once and never changed (a better version is saved under another
-- name); deleted by the site's managers. At most 200 a site (the service).
--
-- Every trigger here is ENABLE ALWAYS (D-067), so replica mode skips none.

CREATE TABLE public.site_builder_templates (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  id uuid NOT NULL
    CHECK (id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  kind text NOT NULL CONSTRAINT site_builder_templates_kind_known
    CHECK (kind IN ('section', 'page')),
  layout jsonb NOT NULL CHECK (jsonb_typeof(layout) = 'object'),
  saved_by uuid NOT NULL REFERENCES public.users (id),
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, site_id) REFERENCES public.sites (organization_id, id)
);

CREATE INDEX site_builder_templates_site
  ON public.site_builder_templates (organization_id, site_id, saved_at DESC);

-- A saved template is never changed.
CREATE FUNCTION public.site_builder_templates_fixed() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'A saved template is never changed.'
    USING ERRCODE = 'integrity_constraint_violation',
          CONSTRAINT = 'site_builder_templates_fixed';
END
$$;

CREATE TRIGGER site_builder_templates_fixed BEFORE UPDATE ON public.site_builder_templates
  FOR EACH ROW EXECUTE FUNCTION public.site_builder_templates_fixed();

ALTER TABLE public.site_builder_templates ENABLE ALWAYS TRIGGER site_builder_templates_fixed;
