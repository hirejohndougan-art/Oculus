-- A site's own picture says whether it was let out of quarantine (S-1610;
-- full review run F12). Amends 0235.
--
-- 0142 marks a content released from quarantine and not found clean since
-- (`released_at`), and such a content is never sent. 0235's read of a
-- site's picture left the mark out, and its reader takes a missing answer
-- as "released", so every picture of a site's own with a scan still to
-- come was refused as if it had been in quarantine: turning a virus scanner
-- on took all of a site's banners off its pages until each was scanned, and
-- turning one off left out for good those it hadn't reached. Now it is
-- answered as for a logo (0150) and a record's files (0142).

CREATE OR REPLACE FUNCTION public.public_site_media(p_org uuid, p_site uuid, p_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object(
    'sha256', m.sha256,
    'size', m.byte_size,
    'mediaType', m.media_type,
    'width', m.width,
    'height', m.height,
    'description', m.description,
    'version', m.version,
    'scanState', fs.state,
    'scanFailure', fs.failure,
    'scanQueued', fs.next_attempt_at IS NOT NULL,
    'rescanRequested', fs.rescan_requested_at IS NOT NULL,
    'released', fs.released_at IS NOT NULL)
  FROM public.site_media m
  LEFT JOIN public.file_scans fs ON fs.organization_id = m.organization_id AND fs.sha256 = m.sha256
  WHERE m.organization_id = p_org AND m.site_id = p_site AND m.id = p_id
$$;
