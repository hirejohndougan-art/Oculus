-- Public reads that look only at the records they are about (S-1600, S-1601,
-- S-1602; full review, run F11). Every answer is the same as before.
-- Measured with 33,000 published records on one server:
--
-- 1. record_public_on_site asks two inner checks of every record: a cultural
--    protocol (0553, 0660) and the NAGPRA mark (0595). As SQL functions their
--    queries were planned again on every call: 0.36 ms a record. As plpgsql
--    the plans are kept for the connection: 0.03 ms. The rules are unchanged.
-- 2. public_record_snapshot (0951): `wanted` read every record of the
--    organization to find the few it returns (`IN ... OR IN ...` can't use
--    the key), and in a small catalog `linked` did too (the planner guesses
--    200 records in the chain and joins them to the whole table). By key:
--    24 reads, a page of Browse, went from 370 to 50 ms.
-- 3. public_records_naming (0153) asked whether each record of the
--    organization is public before looking whether it names the person or
--    place: 12 seconds, past the 5 a public read is given (PUBLIC_READ_TIME_LIMIT_MS).
--    Now it finds what names it first, and asks only of those, in order, until
--    the page is full.
-- 4. public_record_contents (0151) asked it of every part of a collection, and
--    of the parts of each, before taking one page: 1 second for 3,000 parts.
--    Now in order until the page is full, and of the parts of those shown only.
--
-- In 3 and 4 `workflow_state = 'published'` is only a first sieve, so a
-- collection of drafts costs nothing: record_public_on_site still decides.
-- The check is a sub-select on purpose: as a join or a plain condition the
-- planner may run it on every record first.
--
-- 5. Two indexes another one already serves (S-1603), written at every save
--    for nothing: record_versions_by_time (0005) is record_versions_time
--    (0020) read backwards; deed_form_files_form is the start of
--    deed_form_files_once_per_form.

CREATE OR REPLACE FUNCTION public.record_protocol_hides(r public.records) RETURNS boolean
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RETURN (
    SELECT EXISTS (SELECT 1 FROM public.record_protocols x
                   JOIN public.cultural_protocols c
                     ON c.organization_id = x.organization_id AND c.id = x.protocol_id
                   WHERE x.organization_id = r.organization_id
                     AND (c.access <> 'open' OR c.season_from IS NOT NULL))
       AND EXISTS (
         WITH RECURSIVE up(id, depth) AS (
           SELECT v.id, 0 FROM (VALUES (r.id), (r.represents_id)) AS v(id)
           WHERE v.id IS NOT NULL
           UNION
           SELECT p.parent_id, up.depth + 1
           FROM up
           JOIN public.records p ON p.organization_id = r.organization_id AND p.id = up.id
           WHERE p.parent_id IS NOT NULL AND up.depth < 1000
         ),
         today AS (
           SELECT to_char(now() AT TIME ZONE o.time_zone, 'MM-DD') AS day
           FROM public.organizations o WHERE o.id = r.organization_id
         )
         SELECT 1
         FROM up
         JOIN public.record_protocols x
           ON x.organization_id = r.organization_id AND x.record_id = up.id
         JOIN public.cultural_protocols c
           ON c.organization_id = x.organization_id AND c.id = x.protocol_id
         LEFT JOIN today ON true
         WHERE (c.access <> 'open'
                AND NOT public.visitor_sees_protocol(c.organization_id, c.id))
            OR (c.season_from IS NOT NULL AND NOT coalesce(
                  CASE WHEN c.season_from <= c.season_to
                       THEN today.day BETWEEN c.season_from AND c.season_to
                       ELSE today.day >= c.season_from OR today.day <= c.season_to END,
                  false))
       )
  );
END
$$;

CREATE OR REPLACE FUNCTION public.record_nagpra_hides(r public.records) RETURNS boolean
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RETURN (
    SELECT EXISTS (SELECT 1 FROM public.record_nagpra_marks m
                   WHERE m.organization_id = r.organization_id
                     AND (m.record_id = r.id
                          OR (r.kind = 'digital_asset' AND m.record_id = r.represents_id)))
  );
END
$$;

CREATE OR REPLACE FUNCTION public.public_record_snapshot(p_org uuid, p_site uuid, p_record uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH RECURSIVE
  target AS (
    SELECT r.id FROM public.records r
    WHERE r.organization_id = p_org AND r.id = p_record
      AND public.record_public_on_site(r, p_site)
  ),
  chain(id) AS (
    SELECT id FROM target
    UNION
    SELECT n.id
    FROM chain
    JOIN public.records r ON r.organization_id = p_org AND r.id = chain.id
    CROSS JOIN LATERAL unnest(ARRAY[r.parent_id, r.represents_id]) AS n(id)
    WHERE n.id IS NOT NULL
  ),
  linked(id) AS (
    SELECT DISTINCT (item.value ->> 'recordId')::uuid
    FROM public.records r
    CROSS JOIN LATERAL jsonb_each(
      CASE WHEN jsonb_typeof(r.fields) = 'object' THEN r.fields ELSE '{}'::jsonb END) AS f(key, value)
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(f.value) = 'array' THEN f.value ELSE jsonb_build_array(f.value) END
    ) AS item(value)
    WHERE r.organization_id = p_org AND r.id = ANY (ARRAY(SELECT id FROM chain))
      AND jsonb_typeof(item.value) = 'object'
      AND jsonb_typeof(item.value -> 'recordId') = 'string'
      AND (item.value ->> 'recordId') ~
          '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  ),
  up(id) AS (
    SELECT id FROM linked
    UNION
    SELECT n.id
    FROM up
    JOIN public.records r ON r.organization_id = p_org AND r.id = up.id
    CROSS JOIN LATERAL unnest(ARRAY[r.parent_id, r.represents_id]) AS n(id)
    WHERE n.id IS NOT NULL
  ),
  wanted AS (
    SELECT r.*, r.id IN (SELECT id FROM chain) AS in_chain FROM public.records r
    WHERE r.organization_id = p_org
      AND r.id = ANY (ARRAY(SELECT id FROM chain UNION SELECT id FROM up))
  )
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM target) THEN NULL
    WHEN (SELECT count(*) FROM chain) > 10000 OR (SELECT count(*) FROM up) > 10000
      THEN jsonb_build_object('tooMany', true)
    ELSE jsonb_build_object(
      'records', (
        SELECT jsonb_agg(jsonb_build_object(
                 'id', w.id::text, 'organization_id', w.organization_id::text,
                 'site_id', w.site_id::text, 'kind', w.kind, 'template_key', w.template_key,
                 'record_type_key', w.record_type_key,
                 'title', CASE WHEN w.in_chain THEN w.title ELSE 'Linked record' END,
                 'level', w.level,
                 'parent_id', w.parent_id::text, 'media_type', w.media_type,
                 'represents_id', w.represents_id::text, 'agent_type', w.agent_type,
                 'latitude', CASE WHEN w.in_chain THEN w.latitude END,
                 'longitude', CASE WHEN w.in_chain THEN w.longitude END,
                 'fields', CASE WHEN w.in_chain THEN w.fields ELSE '{}'::jsonb END,
                 'created_at',
                 to_char(w.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                 'updated_at',
                 to_char(w.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
               ORDER BY w.id)
        FROM wanted w),
      'public', (
        SELECT jsonb_agg(r.id::text ORDER BY r.id) FROM public.records r
        WHERE r.organization_id = p_org AND r.id = ANY (ARRAY(SELECT w.id FROM wanted w))
          AND public.record_public_on_site(r, p_site)),
      'templates', (
        SELECT jsonb_agg(jsonb_build_object('key', t.key, 'version', t.version,
                                            'definition', t.definition) ORDER BY t.key)
        FROM (SELECT DISTINCT ON (v.key) v.key, v.version, v.definition
              FROM public.template_versions v
              WHERE v.organization_id = p_org
                AND v.key IN (SELECT w.template_key FROM wanted w)
              ORDER BY v.key, v.version DESC) t),
      'identifierTypes', (
        SELECT jsonb_agg(jsonb_build_object('key', t.key, 'definition', t.definition)
                         ORDER BY t.key)
        FROM public.identifier_types t WHERE t.organization_id = p_org),
      'identifiers', (
        SELECT jsonb_agg(jsonb_build_object(
                 'recordId', c.id::text,
                 'current', (
                   SELECT jsonb_agg(jsonb_build_object('type_key', i.type_key, 'value', i.value,
                                                       'key', i.key, 'is_primary', i.is_primary)
                                    ORDER BY i.position)
                   FROM public.record_identifiers i
                   WHERE i.organization_id = p_org AND i.record_id = c.id),
                 'former', (
                   SELECT jsonb_agg(jsonb_build_object(
                            'type_key', f.type_key, 'value', f.value, 'key', f.key,
                            'note', f.note, 'retired_at',
                            to_char(f.retired_at AT TIME ZONE 'UTC',
                                    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
                          ORDER BY f.position)
                   FROM public.former_identifiers f
                   WHERE f.organization_id = p_org AND f.record_id = c.id))
               ORDER BY c.id)
        FROM chain c WHERE EXISTS (SELECT 1 FROM wanted w WHERE w.id = c.id)),
      'accessionHolds',
        public.accession_holds_of(p_org, ARRAY(SELECT w.id FROM wanted w)))
  END
$$;

CREATE OR REPLACE FUNCTION public.public_records_naming(p_org uuid, p_site uuid, p_record uuid,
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
  naming AS MATERIALIZED (
    SELECT c.id, c.title
    FROM target t
    JOIN public.records c ON c.organization_id = p_org AND c.id <> t.id
    WHERE c.workflow_state = 'published'
      AND jsonb_path_exists(c.fields, 'strict $.** ? (@.recordId == $id)',
                            jsonb_build_object('id', t.id::text))
  ),
  page AS (
    SELECT s.id, row_number() OVER (ORDER BY s.title, s.id) AS n
    FROM (SELECT x.id, x.title FROM naming x ORDER BY x.title, x.id) s
    WHERE (SELECT public.record_public_on_site(c, p_site) FROM public.records c
           WHERE c.organization_id = p_org AND c.id = s.id)
    ORDER BY s.title, s.id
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

CREATE OR REPLACE FUNCTION public.public_record_contents(p_org uuid, p_site uuid, p_record uuid,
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
  parts AS MATERIALIZED (
    SELECT c.id, c.title
    FROM target t
    JOIN public.records c ON c.organization_id = p_org AND c.parent_id = t.id
    WHERE c.workflow_state = 'published'
  ),
  page AS MATERIALIZED (
    SELECT s.id, row_number() OVER (ORDER BY s.title, s.id) AS n
    FROM (SELECT x.id, x.title FROM parts x ORDER BY x.title, x.id) s
    WHERE (SELECT public.record_public_on_site(c, p_site) FROM public.records c
           WHERE c.organization_id = p_org AND c.id = s.id)
    ORDER BY s.title, s.id
    OFFSET greatest(coalesce(p_offset, 0), 0)
    LIMIT least(greatest(coalesce(p_limit, 0), 0), 200) + 1
  )
  SELECT jsonb_build_object(
    'level', t.level,
    'children', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', p.id::text,
               'hasChildren', EXISTS (SELECT 1 FROM public.records g
                                      WHERE g.organization_id = p_org AND g.parent_id = p.id
                                        AND g.workflow_state = 'published'
                                        AND public.record_public_on_site(g, p_site)))
               ORDER BY p.n)
      FROM (SELECT * FROM page ORDER BY n
            LIMIT least(greatest(coalesce(p_limit, 0), 0), 200)) p), '[]'::jsonb),
    'more', (SELECT count(*) FROM page) > least(greatest(coalesce(p_limit, 0), 0), 200))
  FROM target t
$$;

DROP INDEX public.record_versions_by_time;
DROP INDEX public.deed_form_files_form;
