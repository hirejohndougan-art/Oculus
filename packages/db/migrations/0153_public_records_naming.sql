-- The published records that name a person, group or place, for its public
-- page (T-080e, D-147). Numbered 0153, reserved in docs/SPRINT.md; built on
-- T-080c's branch.
--
-- The public reader can read no table (D-080). An agent's or a place's page
-- lists the records that link to it (a `record_link` value, or a place
-- value's `recordId`, anywhere in a record's fields: core's linkedIds rule,
-- 0017), and this one function answers them, like the others: SECURITY
-- DEFINER, owned by the migrating owner, search_path pinned, every name
-- qualified, EXECUTE left to PUBLIC (D-064); PUBLIC_READER_FUNCTIONS in
-- roles.ts lists it.
--
-- For agent or place p_record while it is public on site p_site: its kind
-- and agent type, and one page of the records public on the site whose
-- fields hold an object with `recordId` = p_record (IDs only, ordered by
-- title then ID, p_offset and p_limit at most 200), and whether more follow.
-- NULL for anything else. Never a title, a count of everything, or which
-- field holds the link: a link can sit in a staff-only field, so the caller
-- reads each record's public output and lists it only when that output
-- links to the person, group or place itself.
CREATE FUNCTION public.public_records_naming(p_org uuid, p_site uuid, p_record uuid,
  p_offset integer, p_limit integer)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH target AS (
    SELECT r.id, r.kind, r.agent_type FROM public.records r
    WHERE r.organization_id = p_org AND r.id = p_record AND r.kind IN ('agent', 'place')
      AND public.record_public_on_site(r, p_site)
  ),
  page AS (
    SELECT c.id, row_number() OVER (ORDER BY c.title, c.id) AS n
    FROM public.records c
    JOIN target t ON true
    WHERE c.organization_id = p_org AND c.id <> t.id
      AND public.record_public_on_site(c, p_site)
      AND jsonb_path_exists(c.fields, 'strict $.** ? (@.recordId == $id)',
                            jsonb_build_object('id', t.id::text))
    ORDER BY c.title, c.id
    OFFSET greatest(coalesce(p_offset, 0), 0)
    LIMIT least(greatest(coalesce(p_limit, 0), 0), 200) + 1
  )
  SELECT jsonb_build_object(
    'kind', t.kind,
    'agentType', t.agent_type,
    'records', coalesce((SELECT jsonb_agg(p.id::text ORDER BY p.n)
                         FROM (SELECT * FROM page ORDER BY n
                               LIMIT least(greatest(coalesce(p_limit, 0), 0), 200)) p),
                        '[]'::jsonb),
    'more', (SELECT count(*) FROM page) > least(greatest(coalesce(p_limit, 0), 0), 200))
  FROM target t
$$;
