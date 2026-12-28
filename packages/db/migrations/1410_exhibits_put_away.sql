-- Past exhibits and the Trash (S-2940, D-1410).
--
-- site_exhibits_put_away: one row for an exhibit that is in neither the
-- site's list nor its drafts. Its pages stay where they are, as drafts
-- (`site_page_parts`, none of them live), so nothing of it is lost and
-- visitors can be shown none of it.
--   place      `past`: it was on the site and is closed; `trash`: deleted,
--              until `erase_at`, when the background job erases it for good;
--   addresses  where visitors found its pages, so an old link to a past one
--              says it has closed. Never answered for one in the Trash;
--   was_live   it had been on the site: put back from the Trash, it is past;
--   put_by     who moved it; NULL when its last day on view was over.
-- The row goes with the exhibit, and when it is published again.
--
-- public_exhibit_closed(org, site, address): whether a past exhibit had a
-- page there. Nothing else of it is said: not its name, not which page.
-- SECURITY DEFINER as the other public reads (D-064, D-080), listed in
-- roles.ts.

CREATE TABLE public.site_exhibits_put_away (
  organization_id uuid NOT NULL,
  site_id uuid NOT NULL,
  exhibit_id uuid NOT NULL,
  place text NOT NULL CHECK (place IN ('past', 'trash')),
  addresses text[] NOT NULL DEFAULT '{}'::text[],
  was_live boolean NOT NULL,
  put_by uuid REFERENCES public.users (id),
  put_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  erase_at timestamptz,
  PRIMARY KEY (organization_id, site_id, exhibit_id),
  FOREIGN KEY (organization_id, site_id, exhibit_id)
    REFERENCES public.site_page_parts (organization_id, site_id, id) ON DELETE CASCADE,
  CONSTRAINT site_exhibits_put_away_erased CHECK ((place = 'trash') = (erase_at IS NOT NULL)),
  CONSTRAINT site_exhibits_put_away_past CHECK (place = 'trash' OR was_live)
);
CREATE INDEX site_exhibits_put_away_due ON public.site_exhibits_put_away (erase_at)
  WHERE place = 'trash';

CREATE FUNCTION public.public_exhibit_closed(p_org uuid, p_site uuid, p_address text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.site_exhibits_put_away a
    WHERE a.organization_id = p_org AND a.site_id = p_site AND a.place = 'past'
      AND p_address = ANY (a.addresses))
$$;
