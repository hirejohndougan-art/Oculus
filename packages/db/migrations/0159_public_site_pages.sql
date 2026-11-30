-- A site's own pages and its menus, for its public pages (T-084d3, D-161,
-- D-159). Numbered 0159, reserved in docs/SPRINT.md.
--
-- The public reader can read no table (D-080), so, like 0150's
-- public_site_look, two SECURITY DEFINER functions owned by the migrating
-- owner, search_path pinned, every name qualified, EXECUTE left to PUBLIC
-- (D-064); PUBLIC_READER_FUNCTIONS in roles.ts lists them. They return only
-- what the live tables hold (never a draft), and never who changed what or
-- when. The caller checks every document with core again before drawing it.
--
-- public_site_look gains:
--   menus            the site's live menus (0157), as stored, or NULL;
--   pageAddresses    each live page's ID and address (0158), so a menu link
--                    to a page can be drawn as its address;
--   publicRecords    which records the menus link to are public on the site
--                    (record_public_on_site, 0017 and later); the caller
--                    leaves the others out, never naming them.
--
-- public_site_page(org, site, address) is the live page at that address (as
-- stored), the same pageAddresses, and which records the page uses are
-- public on the site; NULL when the site has no page there.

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
    'pageAddresses', (
      SELECT coalesce(jsonb_object_agg(p.value ->> 'id', p.value ->> 'address'), '{}'::jsonb)
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(sp.pages -> 'pages') = 'array' THEN sp.pages -> 'pages'
             ELSE '[]'::jsonb END) AS p(value)
      WHERE jsonb_typeof(p.value -> 'id') = 'string'
        AND jsonb_typeof(p.value -> 'address') = 'string'),
    'publicRecords', (
      SELECT coalesce(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb)
      FROM public.records r
      WHERE r.organization_id = s.organization_id
        AND public.record_public_on_site(r, s.id)
        AND r.id::text IN (
          SELECT v #>> '{}'
          FROM jsonb_path_query(coalesce(sm.menus, '{}'::jsonb), 'lax $.**.recordId') AS q(v)
          WHERE jsonb_typeof(v) = 'string')))
  FROM public.sites s
  LEFT JOIN public.site_themes st ON st.organization_id = s.organization_id AND st.site_id = s.id
  LEFT JOIN public.themes t ON t.key = st.theme_key
  LEFT JOIN public.site_logos l ON l.organization_id = s.organization_id AND l.site_id = s.id
  LEFT JOIN public.file_scans fs ON fs.organization_id = l.organization_id AND fs.sha256 = l.sha256
  LEFT JOIN public.site_menus sm ON sm.organization_id = s.organization_id AND sm.site_id = s.id
  LEFT JOIN public.site_pages sp ON sp.organization_id = s.organization_id AND sp.site_id = s.id
  WHERE s.organization_id = p_org AND s.id = p_site
$$;

CREATE FUNCTION public.public_site_page(p_org uuid, p_site uuid, p_address text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH live AS (
    SELECT sp.organization_id, sp.site_id,
           CASE WHEN jsonb_typeof(sp.pages -> 'pages') = 'array' THEN sp.pages -> 'pages'
                ELSE '[]'::jsonb END AS pages
    FROM public.site_pages sp
    WHERE sp.organization_id = p_org AND sp.site_id = p_site
  ),
  wanted AS (
    SELECT live.organization_id, live.site_id, p.value AS page
    FROM live CROSS JOIN LATERAL jsonb_array_elements(live.pages) AS p(value)
    WHERE p.value ->> 'address' = p_address
    LIMIT 1
  )
  SELECT jsonb_build_object(
    'page', w.page,
    'pageAddresses', (
      SELECT coalesce(jsonb_object_agg(p.value ->> 'id', p.value ->> 'address'), '{}'::jsonb)
      FROM live CROSS JOIN LATERAL jsonb_array_elements(live.pages) AS p(value)
      WHERE jsonb_typeof(p.value -> 'id') = 'string'
        AND jsonb_typeof(p.value -> 'address') = 'string'),
    'publicRecords', (
      SELECT coalesce(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb)
      FROM public.records r
      WHERE r.organization_id = w.organization_id
        AND public.record_public_on_site(r, w.site_id)
        AND r.id::text IN (
          SELECT v #>> '{}'
          FROM jsonb_path_query(w.page, 'lax $.**.recordId') AS q(v)
          WHERE jsonb_typeof(v) = 'string')))
  FROM wanted w
$$;
