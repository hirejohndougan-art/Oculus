-- Which standard pages a site hides (T-205a, D-1010): News, Events, Books,
-- Newspapers, Dictionary and Deed of gift can be hidden. The list is part of
-- the site's published pages (`site_pages.pages -> 'hidden'`), so it is
-- drafted and published with them; the look every public page reads now says
-- it. Nothing else in the function changes: a site that hides nothing reads
-- as it did. Safe to run again.
CREATE OR REPLACE FUNCTION public.public_site_look(p_org uuid, p_site uuid)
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
      'released', fs.released_at IS NOT NULL) END,
    'menus', sm.menus,
    'headerFooter', hf.document,
    'pageAddresses', (
      SELECT coalesce(jsonb_object_agg(p.value ->> 'id', p.value ->> 'address'), '{}'::jsonb)
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(sp.pages -> 'pages') = 'array' THEN sp.pages -> 'pages'
             ELSE '[]'::jsonb END) AS p(value)
      WHERE jsonb_typeof(p.value -> 'id') = 'string'
        AND jsonb_typeof(p.value -> 'address') = 'string'),
    'hiddenPages', CASE WHEN jsonb_typeof(sp.pages -> 'hidden') = 'array' THEN sp.pages -> 'hidden'
                        ELSE '[]'::jsonb END,
    'publicRecords', (
      SELECT coalesce(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb)
      FROM public.records r
      WHERE r.organization_id = s.organization_id
        AND public.record_public_on_site(r, s.id)
        AND r.id::text IN (
          SELECT v #>> '{}'
          FROM jsonb_path_query(
            jsonb_build_array(coalesce(sm.menus, '{}'::jsonb), coalesce(hf.document, '{}'::jsonb)),
            'lax $.**.recordId') AS q(v)
          WHERE jsonb_typeof(v) = 'string')))
  FROM public.sites s
  LEFT JOIN public.site_themes st ON st.organization_id = s.organization_id AND st.site_id = s.id
  LEFT JOIN public.themes t ON t.key = st.theme_key
  LEFT JOIN public.site_logos l ON l.organization_id = s.organization_id AND l.site_id = s.id
  LEFT JOIN public.file_scans fs ON fs.organization_id = l.organization_id AND fs.sha256 = l.sha256
  LEFT JOIN public.site_menus sm ON sm.organization_id = s.organization_id AND sm.site_id = s.id
  LEFT JOIN public.site_pages sp ON sp.organization_id = s.organization_id AND sp.site_id = s.id
  LEFT JOIN public.site_header_footers hf
    ON hf.organization_id = s.organization_id AND hf.site_id = s.id
  WHERE s.organization_id = p_org AND s.id = p_site
$$;
