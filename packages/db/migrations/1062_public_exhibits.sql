-- An exhibit has its own header and menus (T-207c, D-1052), kept with its
-- words in its row (`header`, `menu`, `more`), so they are drafted and
-- published with it. Nothing stored changes: an exhibit without them is
-- shown with the site's, as before.
--
-- public_site_exhibit(org, site, exhibit): one live exhibit as the public
-- pages need it, or NULL for one that isn't live (never published, taken
-- down, not the site's): its words, the mark of the checks they passed, its
-- main page's title and address, and of what its header and menus name, the
-- live pages' addresses and the records public on the site. SECURITY DEFINER
-- as the other public reads (D-064, D-080), listed in roles.ts.
--
-- public_site_page: as 1041, and with a page of an exhibit that has its own
-- header, that exhibit (`own`).

CREATE OR REPLACE FUNCTION public.public_site_exhibit(p_org uuid, p_site uuid, p_exhibit uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT jsonb_build_object(
    'exhibit', e.live,
    'checks', CASE WHEN e.check_mark IS NULL THEN '[]'::jsonb
                   ELSE jsonb_build_array(jsonb_build_array(e.check_version, e.check_mark)) END,
    'cover', jsonb_build_object('title', c.live_name, 'address', c.live_address),
    'pageAddresses', (
      SELECT coalesce(jsonb_object_agg(p.id, p.live_address), '{}'::jsonb)
      FROM public.site_page_parts p
      WHERE p.organization_id = p_org AND p.site_id = p_site
        AND p.id = ANY (e.live_refs) AND p.live_address IS NOT NULL),
    'publicRecords', (
      SELECT coalesce(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb)
      FROM public.records r
      WHERE r.organization_id = p_org AND r.id = ANY (e.live_refs)
        AND public.record_public_on_site(r, p_site)))
  FROM public.site_page_parts e
  JOIN public.site_exhibit_pages x
    ON x.organization_id = p_org AND x.site_id = p_site AND x.live AND x.exhibit_id = e.id
   AND x.position = 0
  JOIN public.site_page_parts c
    ON c.organization_id = p_org AND c.site_id = p_site AND c.id = x.page_id
  WHERE e.organization_id = p_org AND e.site_id = p_site AND e.id = p_exhibit
    AND e.kind = 'exhibit' AND e.live IS NOT NULL AND c.live_address IS NOT NULL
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
        -- What its own header and menus link to, only when it has them (T-207c).
        'own', CASE WHEN h.exhibit ? 'header'
                    THEN public.public_site_exhibit(p_org, p_site, h.exhibit_id) END,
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
