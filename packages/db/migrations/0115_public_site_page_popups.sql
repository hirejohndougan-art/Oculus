-- A page's popup on the site's public pages (T-088g, D-177). Numbered
-- 0115, reserved in docs/SPRINT.md.
--
-- A page's popup (`popup: { globalId, title }`, in the same pages
-- document) shows one of the site's global blocks. public_site_page(org,
-- site, address) is redefined again (same signature and rules as 0101 and
-- 0108) so that `globals` also holds the global block the page's popup
-- shows, and publicRecords the records it uses. Nothing else changes.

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
                ELSE '[]'::jsonb END AS globals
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
        WHERE jsonb_typeof(w.page #> '{popup,globalId}') = 'string')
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
          WHERE jsonb_typeof(v) = 'string')))
  FROM wanted w
$$;
