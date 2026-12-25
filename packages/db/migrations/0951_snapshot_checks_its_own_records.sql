-- One record's public read checks only the records it returns (S-993).
--
-- 0046's public_record_snapshot, unchanged but for how its `public` key finds
-- its records. `r.id IN (SELECT ... FROM wanted)` let the planner run
-- record_public_on_site on every record of the organization and join after:
-- about 90 ms a read at 300 records, 290 ms at 1,000, and a Browse page
-- makes 24 reads. As an array the records are found by their key first, and
-- only they are checked. The answer is the same.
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
    JOIN chain ON r.organization_id = p_org AND r.id = chain.id
    CROSS JOIN LATERAL jsonb_each(
      CASE WHEN jsonb_typeof(r.fields) = 'object' THEN r.fields ELSE '{}'::jsonb END) AS f(key, value)
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(f.value) = 'array' THEN f.value ELSE jsonb_build_array(f.value) END
    ) AS item(value)
    WHERE jsonb_typeof(item.value) = 'object'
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
      AND (r.id IN (SELECT id FROM chain) OR r.id IN (SELECT id FROM up))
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
