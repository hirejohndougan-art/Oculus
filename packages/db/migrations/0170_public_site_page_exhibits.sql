-- A page's exhibit on the public host (T-088i1, D-175). Numbered 0170,
-- reserved in docs/SPRINT.md.
--
-- Exhibits live in the same pages document as the pages (0158's site_pages,
-- `pages -> 'exhibits'`), drafted and published with them (D-149), so no
-- table changes. public_site_page(org, site, address) is redefined (same
-- signature, same SECURITY DEFINER rules as 0159: owned by the migrating
-- owner, search_path pinned, every name qualified, EXECUTE left to PUBLIC,
-- D-064) to add:
--   exhibit   the live exhibit the page is the cover or one of the pages of
--             (as stored), with `parts`: the cover, then its pages in order,
--             each `{ id, title, address }` as the live pages hold them
--             (an ID with no live page is left out); NULL when the page is
--             in no exhibit.
-- Everything else is as 0159 returns it. The caller checks the exhibit with
-- core again before drawing it.
--
-- NOTE for Stage 2: 0166 (T-088f1, global blocks) redefines this function
-- too, from 0159. Whichever of the two merges later must be renumbered above
-- the other and keep both additions (`globals` and `exhibit`).

-- Numbered 0170 by the merge train (built as 0111, on a branch without the
-- global blocks and popups): public_site_page was also rewritten by 0166
-- (a page's global blocks) and 0167 (its popup), so this file's version
-- is 0167's with the exhibit added, not the one the branch wrote; without
-- that it would drop `globals` again.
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
