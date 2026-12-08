-- Which published digital asset hidden from the public stands for a record
-- (T-132c, D-404), so the public pages can draw "Available to view in
-- person" where its picture would be. The asset's files stay out of every
-- public read (`public_record_files`, 0425); this answers one record ID
-- only: the record itself when it is a hidden digital asset public on the
-- site, else the first hidden, published digital asset of the site that
-- represents it (in the order the item page lists its scans: title, then
-- when made), else NULL. Never who hid it, when, or anything about files.
--
-- The public reader can read no table (D-080), so it is a SECURITY DEFINER
-- function owned by the migrating owner, search_path pinned, every name
-- qualified, EXECUTE left to PUBLIC (D-064), listed in roles.ts's
-- PUBLIC_READER_FUNCTIONS. The public pages read the asset it names through
-- `readPublicRecord` before drawing anything, as they do before its files.

CREATE FUNCTION public.public_hidden_asset_for(p_org uuid, p_site uuid, p_record uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT a.id
  FROM public.records a
  JOIN public.hidden_assets h ON h.organization_id = a.organization_id AND h.record_id = a.id
  WHERE a.organization_id = p_org AND a.kind = 'digital_asset'
    AND ((a.id = p_record AND public.record_public_on_site(a, p_site))
         -- A scan as the item page lists them (listScanCandidates): published, of this site.
         OR (a.represents_id = p_record AND a.workflow_state = 'published' AND a.site_id = p_site))
  ORDER BY a.id = p_record DESC, a.title COLLATE "C", a.created_at, a.id
  LIMIT 1
$$;
