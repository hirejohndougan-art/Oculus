-- A published archival unit's contents for its public page (T-080c, D-147).
-- Numbered 0151, reserved in docs/SPRINT.md; built on T-080b's branch.
--
-- The public reader can read no table (D-080). A collection's or finding
-- aid's page lists the parts filed under it (records.parent_id: only
-- archival units have parents, 0002), and this one function answers them,
-- like public_record_snapshot (0017): SECURITY DEFINER, owned by the
-- migrating owner, search_path pinned, every name qualified, EXECUTE left to
-- PUBLIC (D-064); PUBLIC_READER_FUNCTIONS in roles.ts lists it.
--
-- For archival unit p_record while it is public on site p_site: its level,
-- and one page of the children that are public on the site too (IDs only,
-- ordered by title then ID, p_offset and p_limit at most 200), each with
-- whether it has a public child itself, and whether more follow. NULL for
-- anything else (not public there, not an archival unit, another
-- organization's or site's, no such record). Never a title, a count of
-- everything, or anything about a part that isn't public: the caller reads
-- each child's public output (which applies every other rule, D-114's holds
-- included) and shows only those that read; a part that doesn't is left out
-- without a trace.
CREATE FUNCTION public.public_record_contents(p_org uuid, p_site uuid, p_record uuid,
  p_offset integer, p_limit integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH target AS (
    SELECT r.id, r.level FROM public.records r
    WHERE r.organization_id = p_org AND r.id = p_record AND r.kind = 'archival_unit'
      AND public.record_public_on_site(r, p_site)
  ),
  page AS (
    SELECT c.id,
      EXISTS (SELECT 1 FROM public.records g
              WHERE g.organization_id = p_org AND g.parent_id = c.id
                AND public.record_public_on_site(g, p_site)) AS has_children,
      row_number() OVER (ORDER BY c.title, c.id) AS n
    FROM public.records c
    JOIN target t ON true
    WHERE c.organization_id = p_org AND c.parent_id = t.id
      AND public.record_public_on_site(c, p_site)
    ORDER BY c.title, c.id
    OFFSET greatest(coalesce(p_offset, 0), 0)
    LIMIT least(greatest(coalesce(p_limit, 0), 0), 200) + 1
  )
  SELECT jsonb_build_object(
    'level', t.level,
    'children', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id::text,
                            'hasChildren', p.has_children) ORDER BY p.n)
                          FROM (SELECT * FROM page ORDER BY n
                                LIMIT least(greatest(coalesce(p_limit, 0), 0), 200)) p),
                         '[]'::jsonb),
    'more', (SELECT count(*) FROM page) > least(greatest(coalesce(p_limit, 0), 0), 200))
  FROM target t
$$;
