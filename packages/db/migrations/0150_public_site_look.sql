-- What a public site looks like, for its server-built pages (T-080a,
-- D-147). Numbered 0150 (built as 0086, 0140 at its Stage 2 review; moved
-- above 0142 by the merge train, as the logo's scan carries 0142's released
-- mark); after T-079c's logos (0137) and T-079a's themes (0079).
--
-- The public reader can read no table (D-080). Its pages need the site's
-- name, the theme it chose with its own adjustments (0079), and its logo
-- (0137): this one function answers them for one site of one organization,
-- like public_record_snapshot (0017): SECURITY DEFINER, owned by the
-- migrating owner, search_path pinned, every name qualified, EXECUTE left to
-- PUBLIC (D-064); PUBLIC_READER_FUNCTIONS in roles.ts lists it.
--
-- Nothing staff-only: never who chose or changed what, or when; the logo's
-- description is its public alternative text (D-027) and its content hash
-- names the bytes the site shows. The theme and adjustments are returned as
-- stored; the caller checks them with core again before drawing anything,
-- and draws a plain default look when they don't pass. NULL for a site that
-- isn't the organization's.
--
-- It answers for any site of the organization, not only one with a public
-- host: the database doesn't know which sites have one (OCULUS_PUBLIC_SITES
-- does), so the server asks only for the site a request's host maps to. A
-- caller would need both IDs, and gets a name, a look and a logo's hash.
CREATE FUNCTION public.public_site_look(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object(
    'siteName', s.name,
    'theme', t.theme,
    'adjustments', st.adjustments,
    'logo', CASE WHEN l.site_id IS NULL THEN NULL ELSE jsonb_build_object(
      'sha256', l.sha256,
      'size', l.byte_size,
      'mediaType', l.media_type,
      'width', l.width,
      'height', l.height,
      'description', l.description,
      'version', l.version,
      'scanState', fs.state,
      'scanFailure', fs.failure,
      'scanQueued', fs.next_attempt_at IS NOT NULL,
      'rescanRequested', fs.rescan_requested_at IS NOT NULL,
      'released', fs.released_at IS NOT NULL) END)
  FROM public.sites s
  LEFT JOIN public.site_themes st ON st.organization_id = s.organization_id AND st.site_id = s.id
  LEFT JOIN public.themes t ON t.key = st.theme_key
  LEFT JOIN public.site_logos l ON l.organization_id = s.organization_id AND l.site_id = s.id
  LEFT JOIN public.file_scans fs ON fs.organization_id = l.organization_id AND fs.sha256 = l.sha256
  WHERE s.organization_id = p_org AND s.id = p_site
$$;
