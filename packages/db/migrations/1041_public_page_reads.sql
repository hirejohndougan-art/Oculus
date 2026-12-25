-- A visit reads one page (T-208b, D-1031): the page at its address, found
-- through the index, and the addresses of only what it, its menus, header
-- and footer link to; never the site's whole list. So a visit takes no
-- longer on a site of ten thousand pages than on one of fifty.
--
-- The public reader still reads no table (D-080): SECURITY DEFINER functions
-- of the migrating owner, search_path pinned, every name qualified, EXECUTE
-- left to PUBLIC (D-064), listed in roles.ts's PUBLIC_READER_FUNCTIONS. They
-- return only what is live: a drafted page is never named, nor whether an
-- ID or address is one's. The caller checks every document with core again.
--
-- public_site_look: as 1020, its `pageAddresses` only those just said.
--
-- public_site_page: as 1040, and
--   pageAddresses  of the live pages this page and its global blocks name;
--   pages          the pages above it (/visit for /visit/hours), for
--                  breadcrumbs; every page of the site only on a page that
--                  lists them (the Sitemap widget);
--   exhibit        the exhibit's own words, its cover, how many pages it has
--                  and which this is (0: the cover): on the cover all of its
--                  pages in order, on another the one before and after.
--
-- public_site_page_addresses(org, site, ids): where these live pages are,
-- for a page's form and stylesheet, which name it by its ID.
--
-- public_site_page_list(org, site, offset, limit): how many live pages the
-- site has, and the addresses of some, in order: for the sitemap only.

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
    -- Only where its menus, header and footer link to, and the standard pages
    -- of its own that Oculus links to by itself (the footer's legal pages,
    -- Contact, How to read our records, a menu's standard links).
    'pageAddresses', (
      SELECT coalesce(jsonb_object_agg(a.id, a.live_address), '{}'::jsonb)
      FROM (
        SELECT p.id, p.live_address FROM public.site_page_parts p
        WHERE p.organization_id = s.organization_id AND p.site_id = s.id
          AND p.id = ANY (named.ids) AND p.live_address IS NOT NULL
        UNION
        SELECT p.id, p.live_address FROM public.site_page_parts p
        WHERE p.organization_id = s.organization_id AND p.site_id = s.id
          AND p.live_address IN ('/our-collections', '/about', '/contact',
                                 '/how-to-read-our-records', '/privacy', '/terms-of-use',
                                 '/accessibility')) a),
    'hiddenPages', CASE WHEN jsonb_typeof(sp.pages -> 'hidden') = 'array' THEN sp.pages -> 'hidden'
                        ELSE '[]'::jsonb END,
    'publicRecords', (
      SELECT coalesce(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb)
      FROM public.records r
      WHERE r.organization_id = s.organization_id
        AND public.record_public_on_site(r, s.id)
        AND r.id = ANY (named.ids)))
  FROM public.sites s
  LEFT JOIN public.site_themes st ON st.organization_id = s.organization_id AND st.site_id = s.id
  LEFT JOIN public.themes t ON t.key = st.theme_key
  LEFT JOIN public.site_logos l ON l.organization_id = s.organization_id AND l.site_id = s.id
  LEFT JOIN public.file_scans fs ON fs.organization_id = l.organization_id AND fs.sha256 = l.sha256
  LEFT JOIN public.site_menus sm ON sm.organization_id = s.organization_id AND sm.site_id = s.id
  LEFT JOIN public.site_pages sp ON sp.organization_id = s.organization_id AND sp.site_id = s.id
  LEFT JOIN public.site_header_footers hf
    ON hf.organization_id = s.organization_id AND hf.site_id = s.id
  CROSS JOIN LATERAL (
    SELECT public.site_part_ids(jsonb_build_array(sm.menus, hf.document)) AS ids) named
  WHERE s.organization_id = p_org AND s.id = p_site
$$;

CREATE OR REPLACE FUNCTION public.public_site_page(p_org uuid, p_site uuid, p_address text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH wanted AS (
    SELECT p.id, p.live AS page, p.live_refs AS refs, p.check_version, p.check_mark
    FROM public.site_page_parts p
    WHERE p.organization_id = p_org AND p.site_id = p_site AND p.live_address = p_address
  ),
  placed AS (
    SELECT g.id, g.live AS global, g.live_refs AS refs, g.check_version, g.check_mark
    FROM wanted w
    JOIN public.site_page_parts g
      ON g.organization_id = p_org AND g.site_id = p_site AND g.id = ANY (w.refs)
    WHERE g.kind = 'global' AND g.live IS NOT NULL
      AND g.id::text IN (
        SELECT b.value ->> 'globalId'
        FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(w.page -> 'blocks') = 'array' THEN w.page -> 'blocks'
               ELSE '[]'::jsonb END) AS b(value)
        WHERE b.value ->> 'type' = 'global'
          AND jsonb_typeof(b.value -> 'globalId') = 'string'
        UNION
        SELECT w.page #>> '{popup,globalId}'
        WHERE jsonb_typeof(w.page #> '{popup,globalId}') = 'string'
        UNION
        -- A builder page's global widgets (T-131d): anywhere in its layout.
        SELECT q.v #>> '{}'
        FROM jsonb_path_query(w.page, 'lax $.layout.**.settings.globalId') AS q(v)
        WHERE jsonb_typeof(q.v) = 'string'
        UNION
        -- A page of Blueprint's editor (T-199d): in a block it kept whole.
        SELECT q.v #>> '{}'
        FROM jsonb_path_query(w.page, 'lax $.blueprint.**.settings.block.globalId') AS q(v)
        WHERE jsonb_typeof(q.v) = 'string')
  ),
  -- Every ID the page and its global blocks name.
  named AS (
    SELECT array(SELECT DISTINCT i.id
                 FROM (SELECT unnest(w.refs) AS id FROM wanted w
                       UNION ALL
                       SELECT unnest(placed.refs) FROM placed) i) AS ids
  ),
  here AS (
    SELECT x.exhibit_id, x.position, e.live AS exhibit, e.check_version, e.check_mark
    FROM wanted w
    JOIN public.site_exhibit_pages x
      ON x.organization_id = p_org AND x.site_id = p_site AND x.live AND x.page_id = w.id
    JOIN public.site_page_parts e
      ON e.organization_id = p_org AND e.site_id = p_site AND e.id = x.exhibit_id
    WHERE e.live IS NOT NULL
  )
  SELECT jsonb_build_object(
    'page', w.page,
    -- The marks of the checks the page, its global blocks and its exhibit passed.
    'checks', (
      SELECT coalesce(jsonb_agg(jsonb_build_array(c.check_version, c.check_mark)), '[]'::jsonb)
      FROM (SELECT w.check_version, w.check_mark
            UNION ALL SELECT placed.check_version, placed.check_mark FROM placed
            UNION ALL SELECT here.check_version, here.check_mark FROM here) c
      WHERE c.check_mark IS NOT NULL),
    'globals', (SELECT coalesce(jsonb_object_agg(placed.id, placed.global), '{}'::jsonb)
                FROM placed),
    'pageAddresses', (
      SELECT coalesce(jsonb_object_agg(p.id, p.live_address), '{}'::jsonb)
      FROM public.site_page_parts p
      WHERE p.organization_id = p_org AND p.site_id = p_site
        AND p.id = ANY ((SELECT named.ids FROM named)::uuid[]) AND p.live_address IS NOT NULL),
    'pages', CASE
      WHEN jsonb_path_exists(w.page, 'lax $.blueprint.**.widgetType ? (@ == "sitemap")') THEN (
        SELECT coalesce(jsonb_agg(jsonb_build_object('title', p.live_name,
                                                     'address', p.live_address)
                                  ORDER BY p.live_position, p.id), '[]'::jsonb)
        FROM public.site_page_parts p
        WHERE p.organization_id = p_org AND p.site_id = p_site AND p.live_address IS NOT NULL)
      ELSE (
        SELECT coalesce(jsonb_agg(jsonb_build_object('title', p.live_name,
                                                     'address', p.live_address)
                                  ORDER BY p.live_address), '[]'::jsonb)
        FROM public.site_page_parts p
        WHERE p.organization_id = p_org AND p.site_id = p_site
          -- /a, /a/b for /a/b/c: an address has at most four parts, and these are the ones above it.
          AND p.live_address = ANY (array(
            SELECT array_to_string((string_to_array(p_address, '/'))[1:n], '/')
            FROM generate_series(2, cardinality(string_to_array(p_address, '/')) - 1) AS n)))
      END,
    'publicRecords', (
      SELECT coalesce(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb)
      FROM public.records r
      WHERE r.organization_id = p_org AND r.id = ANY ((SELECT named.ids FROM named)::uuid[])
        AND public.record_public_on_site(r, p_site)),
    'exhibit', (
      SELECT jsonb_build_object(
        'exhibit', h.exhibit,
        'at', (SELECT count(*) FROM public.site_exhibit_pages x
               WHERE x.organization_id = p_org AND x.site_id = p_site AND x.live
                 AND x.exhibit_id = h.exhibit_id AND x.position < h.position),
        'of', (SELECT count(*) - 1 FROM public.site_exhibit_pages x
               WHERE x.organization_id = p_org AND x.site_id = p_site AND x.live
                 AND x.exhibit_id = h.exhibit_id),
        'parts', (
          SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.live_name,
                                                       'address', p.live_address)
                                    ORDER BY o.position), '[]'::jsonb)
          FROM (
            SELECT x.page_id, x.position FROM public.site_exhibit_pages x
            WHERE x.organization_id = p_org AND x.site_id = p_site AND x.live
              AND x.exhibit_id = h.exhibit_id AND (h.position = 0 OR x.position = 0)
            UNION
            (SELECT x.page_id, x.position FROM public.site_exhibit_pages x
             WHERE x.organization_id = p_org AND x.site_id = p_site AND x.live
               AND x.exhibit_id = h.exhibit_id AND x.position < h.position
             ORDER BY x.position DESC LIMIT 1)
            UNION
            (SELECT x.page_id, x.position FROM public.site_exhibit_pages x
             WHERE x.organization_id = p_org AND x.site_id = p_site AND x.live
               AND x.exhibit_id = h.exhibit_id AND x.position > h.position
             ORDER BY x.position LIMIT 1)
          ) o
          JOIN public.site_page_parts p
            ON p.organization_id = p_org AND p.site_id = p_site AND p.id = o.page_id))
      FROM here h))
  FROM wanted w
$$;

CREATE FUNCTION public.public_site_page_addresses(p_org uuid, p_site uuid, p_ids uuid[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT coalesce(jsonb_object_agg(p.id, p.live_address), '{}'::jsonb)
  FROM public.site_page_parts p
  WHERE p.organization_id = p_org AND p.site_id = p_site AND p.id = ANY (p_ids)
    AND p.live_address IS NOT NULL
$$;

CREATE FUNCTION public.public_site_page_list(p_org uuid, p_site uuid, p_offset integer, p_limit integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object(
    'count', (SELECT count(p.live_address) FROM public.site_page_parts p
              WHERE p.organization_id = p_org AND p.site_id = p_site),
    'pages', (SELECT coalesce(jsonb_agg(jsonb_build_array(o.id, o.live_address)
                                        ORDER BY o.live_address), '[]'::jsonb)
              FROM (SELECT p.id, p.live_address FROM public.site_page_parts p
                    WHERE p.organization_id = p_org AND p.site_id = p_site
                      AND p.live_address IS NOT NULL
                    ORDER BY p.live_address OFFSET greatest(p_offset, 0)
                    LIMIT least(greatest(p_limit, 0), 50000)) o))
$$;
