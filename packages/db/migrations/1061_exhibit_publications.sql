-- Each exhibit is published by itself, apart from the site's pages and the
-- other exhibits (T-207b, D-1051), and can be taken down again. The log of
-- what was published says which exhibit. Nothing that is there changes, and
-- it is safe to run again.
ALTER TABLE public.site_design_publications ADD COLUMN IF NOT EXISTS exhibit_id uuid;
ALTER TABLE public.site_design_publications
  DROP CONSTRAINT site_design_publications_action_known,
  DROP CONSTRAINT site_design_publications_parts_known,
  ADD CONSTRAINT site_design_publications_action_known
    CHECK (action IN ('published', 'discarded') OR (action = 'unpublished' AND exhibit_id IS NOT NULL)),
  ADD CONSTRAINT site_design_publications_parts_known
    CHECK ((exhibit_id IS NULL AND cardinality(parts) >= 1
            AND parts <@ ARRAY['theme', 'menus', 'pages', 'page_templates', 'header_footer'])
           OR (exhibit_id IS NOT NULL AND parts = ARRAY['exhibit']));
