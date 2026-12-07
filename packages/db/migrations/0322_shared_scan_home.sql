-- A shared item's scans on the receiving site (S-190, D-314; S-182, T-041f,
-- T-058e, D-111). Numbered 0322: built as 0310, renumbered above main's
-- 0321 (E2's) when it merged; 0311, 0312 and 0320 are reserved by other
-- branches (SPRINT.md). The runner refuses a file that sorts before one
-- already applied (out_of_order), so a later branch renumbers above it.
--
-- An item accepted into a second site (D-111) shows there as its home site
-- shows it. Since S-182 an item's public page also shows the pictures and
-- files of the published scans (digital assets) that represent it; for a
-- shared item they showed nowhere but at home. shared_scan_home answers,
-- for a record ID asked for on public site p_site of organization p_org,
-- where that scan lives, and only while all of these hold:
--   - it is a digital asset that represents an item, and it is public on
--     its own home site now (record_public_on_site: published, on a site);
--   - its item is shared into (p_org, p_site) and that share answers
--     (shared_record_home, 0036: accepted, the item public on its own home
--     site now, not the second site's own, its ID unambiguous), so ending
--     the share or withdrawing the item takes its scans off the second
--     site at once, with the item;
--   - the scan's home is the item's home (same organization and site): a
--     scan another site keeps of the item never rides along;
--   - the ID is unambiguous: exactly one record of any organization has it,
--     and no record of p_site itself has it.
-- Otherwise NULL, the same NULL for every other case.
--
-- It returns the home organization's and site's IDs and names and the
-- item's ID, never a value of the scan. The scan's files are then read with
-- public_record_files (0076 and after) for the HOME organization and site,
-- the very read the home site's pages make, so the second site gets no
-- file its home site's public doesn't (files not public, held, infected or
-- removed stay out by those rules).
--
-- The scan is looked up by its primary key (organization_id, id), one probe
-- per organization (an install has few); records has no index on id alone.
--
-- SECURITY DEFINER, owned by the migrating owner, with a pinned search_path
-- and every name qualified ("Writing SECURITY DEFINER Functions Safely",
-- PostgreSQL 16), so the public reader, which can read no table (D-080),
-- can call it; PUBLIC_READER_FUNCTIONS in roles.ts lists it.
CREATE FUNCTION public.shared_scan_home(p_org uuid, p_site uuid, p_scan uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH holders AS (
    SELECT s
    FROM public.organizations o
    JOIN public.records s ON s.organization_id = o.id AND s.id = p_scan
  ),
  found AS (
    SELECT public.shared_record_home(p_org, p_site, (h.s).represents_id)
             || pg_catalog.jsonb_build_object('itemId', (h.s).represents_id::text) AS home,
           (h.s).organization_id AS organization_id,
           (h.s).site_id AS site_id
    FROM holders h
    WHERE (h.s).kind = 'digital_asset'
      AND (h.s).represents_id IS NOT NULL
      AND public.record_public_on_site(h.s, (h.s).site_id)
  )
  SELECT CASE
    WHEN (SELECT pg_catalog.count(*) FROM holders) = 1
     AND NOT EXISTS (SELECT 1 FROM public.records own
                     WHERE own.organization_id = p_org AND own.id = p_scan
                       AND own.site_id = p_site)
    THEN (SELECT f.home FROM found f
          WHERE f.home IS NOT NULL
            AND f.home ->> 'organizationId' = f.organization_id::text
            AND f.home ->> 'siteId' = f.site_id::text)
  END
$$;
