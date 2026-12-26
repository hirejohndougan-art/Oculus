-- Lesson pages (T-209d, D-1102): a page's lesson is part of its document, so
-- nothing is stored apart. This only lets the Lessons list find a site's
-- published ones without reading every page. Safe to run again.
CREATE INDEX IF NOT EXISTS site_page_parts_lessons
  ON public.site_page_parts (organization_id, site_id)
  WHERE kind = 'page' AND live ? 'lesson';
