-- Scans follow an item shown on other sites (S-230, D-486; T-122, D-288).
-- Numbered 0492: round 3 gives N10 migrations 0492 to 0497 (SPRINT.md);
-- the merge train renumbers a migration that would land below main's
-- highest.
--
-- An item shown on another site of its organization (a row in
-- record_site_showings) showed there without its scans: the digital assets
-- that represent it stayed on their own home site only. Now a published
-- scan rides along with its item: record_public_on_site(scan, s) also says
-- yes when
--   - the scan is a digital asset representing an item, and is published
--     on a home site (as always),
--   - its item is published on that same home site (a scan another site
--     keeps of the item never rides along, as D-314 says for shares), and
--   - its item has a showing row for s.
-- Because every public read goes through record_public_on_site, the scan is
-- then on s exactly as its item is: its page, its files (public_record_files
-- with s's own rules: held, removed, infected and draft files never), its
-- pictures, browse, search and OAI-PMH, read through s (its field toggles,
-- its public access, its host). Stopping the item's showing, withdrawing or
-- moving the item (whose trigger ends its rows), or withdrawing or moving
-- the scan takes the scan off s at once; nothing is stored for the scan.
--
-- public_hidden_asset_for (0436) listed only the site's own scans; it now
-- lists the scans public on the site, so a hidden asset of a shown item
-- draws its "Available to view in person" placeholder there too.
--
-- Cost: one more probe (records by primary key, then the showings' primary
-- key), only for a published digital asset with an item, asked about a site
-- that isn't its home.

CREATE OR REPLACE FUNCTION public.record_public_on_site(r public.records, s uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT r.workflow_state = 'published' AND r.site_id IS NOT NULL
    AND (r.site_id = s
         OR EXISTS (SELECT 1 FROM public.record_site_showings w
                    WHERE w.organization_id = r.organization_id AND w.record_id = r.id
                      AND w.site_id = s)
         OR (r.kind = 'digital_asset' AND r.represents_id IS NOT NULL
             AND EXISTS (SELECT 1
                         FROM public.records i
                         JOIN public.record_site_showings w
                           ON w.organization_id = i.organization_id AND w.record_id = i.id
                          AND w.site_id = s
                         WHERE i.organization_id = r.organization_id
                           AND i.id = r.represents_id
                           AND i.site_id = r.site_id
                           AND i.workflow_state = 'published')))
$$;

CREATE OR REPLACE FUNCTION public.public_hidden_asset_for(p_org uuid, p_site uuid, p_record uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT a.id
  FROM public.records a
  JOIN public.hidden_assets h ON h.organization_id = a.organization_id AND h.record_id = a.id
  WHERE a.organization_id = p_org AND a.kind = 'digital_asset'
    AND ((a.id = p_record AND public.record_public_on_site(a, p_site))
         -- A scan as the item page lists them (listScanCandidates): public on the site.
         OR (a.represents_id = p_record AND public.record_public_on_site(a, p_site)))
  ORDER BY a.id = p_record DESC, a.title COLLATE "C", a.created_at, a.id
  LIMIT 1
$$;
