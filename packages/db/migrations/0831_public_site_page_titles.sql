-- A site's own page also gives every live page's title and address, in the
-- site's order (T-200d2), for the breadcrumbs and sitemap widgets. Each is
-- already public: the title is on the page and the address in sitemap.xml.
--
-- And a page of Blueprint's editor (T-199d) gives the shared blocks it
-- places: 0560 looked for them only in the first page builder's layout, so
-- a page moved to the new editor lost them on the public site.
--
-- The same function otherwise: SECURITY DEFINER, search_path pinned, its
-- grants kept.

CREATE OR REPLACE FUNCTION public.public_site_page(p_org uuid, p_site uuid, p_address text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH live AS (
    SELECT sp.organization_id, sp.site_id,
           CASE WHEN jsonb_typeof(sp.pages -> 'pages') = 'array' THEN sp.pages -> 'pages'
                ELSE '[]'::jsonb END AS pages,
           CASE WHEN jsonb_typeof(sp.pages -> 'globals') = 'array' THEN sp.pages -> 'globals'
                ELSE '[]'::jsonb END AS globals,
           CASE WHEN jsonb_typeof(sp.pages -> 'exhibits') = 'array' THEN sp.pages -> 'exhibits'
                ELSE '[]'::jsonb END AS exhibits
    FROM public.site_pages sp
    WHERE sp.organization_id = p_org AND sp.site_id = p_site
  ),
  wanted AS (
    SELECT live.organization_id, live.site_id, live.globals, p.value AS page
    FROM live CROSS JOIN LATERAL jsonb_array_elements(live.pages) AS p(value)
    WHERE p.value ->> 'address' = p_address
    LIMIT 1
  ),
  placed AS (
    SELECT g.value AS global
    FROM wanted w CROSS JOIN LATERAL jsonb_array_elements(w.globals) AS g(value)
    WHERE jsonb_typeof(g.value -> 'id') = 'string'
      AND g.value ->> 'id' IN (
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
  )
  SELECT jsonb_build_object(
    'page', w.page,
    'globals', (SELECT coalesce(jsonb_object_agg(placed.global ->> 'id', placed.global), '{}'::jsonb)
                FROM placed),
    'pageAddresses', (
      SELECT coalesce(jsonb_object_agg(p.value ->> 'id', p.value ->> 'address'), '{}'::jsonb)
      FROM live CROSS JOIN LATERAL jsonb_array_elements(live.pages) AS p(value)
      WHERE jsonb_typeof(p.value -> 'id') = 'string'
        AND jsonb_typeof(p.value -> 'address') = 'string'),
    'pages', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'title', p.value ->> 'title',
               'address', p.value ->> 'address') ORDER BY p.n), '[]'::jsonb)
      FROM live CROSS JOIN LATERAL jsonb_array_elements(live.pages)
             WITH ORDINALITY AS p(value, n)
      WHERE jsonb_typeof(p.value -> 'title') = 'string'
        AND jsonb_typeof(p.value -> 'address') = 'string'),
    'publicRecords', (
      SELECT coalesce(jsonb_agg(r.id::text ORDER BY r.id), '[]'::jsonb)
      FROM public.records r
      WHERE r.organization_id = w.organization_id
        AND public.record_public_on_site(r, w.site_id)
        AND r.id::text IN (
          SELECT v #>> '{}'
          FROM jsonb_path_query(w.page, 'lax $.**.recordId') AS q(v)
          WHERE jsonb_typeof(v) = 'string'
          UNION
          SELECT v #>> '{}'
          FROM placed CROSS JOIN LATERAL jsonb_path_query(placed.global, 'lax $.**.recordId') AS q(v)
          WHERE jsonb_typeof(v) = 'string')),
    'exhibit', (
      SELECT jsonb_build_object(
        'exhibit', e.value,
        'parts', (
          SELECT coalesce(jsonb_agg(jsonb_build_object(
                   'id', p.value ->> 'id',
                   'title', p.value ->> 'title',
                   'address', p.value ->> 'address') ORDER BY o.n), '[]'::jsonb)
          FROM jsonb_array_elements(
                 jsonb_build_array(e.value -> 'coverPageId')
                 || CASE WHEN jsonb_typeof(e.value -> 'pageIds') = 'array'
                         THEN e.value -> 'pageIds' ELSE '[]'::jsonb END)
               WITH ORDINALITY AS o(id, n)
          JOIN live l2 ON true
          CROSS JOIN LATERAL jsonb_array_elements(l2.pages) AS p(value)
          WHERE jsonb_typeof(o.id) = 'string'
            AND p.value ->> 'id' = o.id #>> '{}'
            AND jsonb_typeof(p.value -> 'title') = 'string'
            AND jsonb_typeof(p.value -> 'address') = 'string'))
      FROM live CROSS JOIN LATERAL jsonb_array_elements(live.exhibits) AS e(value)
      WHERE jsonb_typeof(e.value) = 'object'
        AND (e.value ->> 'coverPageId' = w.page ->> 'id'
             OR (jsonb_typeof(e.value -> 'pageIds') = 'array'
                 AND e.value -> 'pageIds' @> jsonb_build_array(w.page ->> 'id')))
      LIMIT 1))
  FROM wanted w
$$;
