-- A site's own media on its public host (T-088e2, D-171). Numbered 0235,
-- reserved in docs/SPRINT.md.
--
-- The public reader can read no table (D-080), so, like 0150's
-- public_site_look for the logo, a SECURITY DEFINER function owned by the
-- migrating owner, search_path pinned, every name qualified, EXECUTE left to
-- PUBLIC (D-064), listed in roles.ts's PUBLIC_READER_FUNCTIONS.
--
-- public_site_media(org, site, id): one image of the site's media (0232), as
-- the public pages need it to send it and draw it: its content, size, type,
-- sides, description and version, and its content's scan result (the
-- caller applies the logo's scan rules, D-113); NULL when the site has no
-- such image. Never who added it or when, never another site's.

CREATE FUNCTION public.public_site_media(p_org uuid, p_site uuid, p_id uuid)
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
    'rescanRequested', fs.rescan_requested_at IS NOT NULL)
  FROM public.site_media m
  LEFT JOIN public.file_scans fs ON fs.organization_id = m.organization_id AND fs.sha256 = m.sha256
  WHERE m.organization_id = p_org AND m.site_id = p_site AND m.id = p_id
$$;
