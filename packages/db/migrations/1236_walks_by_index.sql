-- Walks below a large collection, and a site's map, by index (S-1620 to
-- S-1622; full review, run F13). Every answer is the same as before. Measured with a
-- collection of 15,000 items and their scans, and 300 places, on one server.
--
-- 1. What is below a record was found with `parent_id = x OR represents_id =
--    x`. Where the planner guesses that a parent holds many records (a site
--    with few collections, or one large one) it reads the whole catalogue
--    again for every record reached: putting that collection under a cultural
--    protocol (0556) ran past 30 seconds, so it could not be done. Now each
--    side is asked of its own index; `BETWEEN x AND x` is `= x` with a guess
--    that doesn't depend on the collections' sizes. The same for completing a
--    deaccession (0397) and for filing records under one (0850). The server's
--    own walks do the same (catalog.ts, `oneBelow`).
-- 2. public_record_points (0628, 0629, 1172) asked whether each place of the
--    site is public again for every record: millions of times, minutes, past
--    the 5 seconds a public read is given. Now each place is asked once, and
--    records in order until the map is full.
-- 3. visitor_sees_protocol (0660) is asked of every record under a protocol;
--    a SQL function there is planned again each time, a plpgsql one keeps its
--    plan: four times faster. The rule is unchanged.
--
-- `workflow_state = 'published'` in 2 is only a first sieve:
-- record_public_on_site still decides.

CREATE OR REPLACE FUNCTION public.drop_protocol_hidden_from_public(org uuid, roots uuid[])
RETURNS integer
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  hidden uuid[];
  moved integer := 0;
  n integer;
BEGIN
  IF roots IS NULL OR cardinality(roots) = 0 THEN
    RETURN 0;
  END IF;
  -- Nothing can hide: one short probe.
  IF NOT EXISTS (SELECT 1 FROM public.record_protocols x
                 JOIN public.cultural_protocols c
                   ON c.organization_id = x.organization_id AND c.id = x.protocol_id
                 WHERE x.organization_id = org
                   AND (c.access <> 'open' OR c.season_from IS NOT NULL)) THEN
    RETURN 0;
  END IF;
  WITH RECURSIVE down(id, depth) AS (
    SELECT DISTINCT v, 0 FROM unnest(roots) AS v WHERE v IS NOT NULL
    UNION
    SELECT c.id, down.depth + 1
    FROM down
    CROSS JOIN LATERAL (
      SELECT p.id FROM public.records p
      WHERE p.organization_id = org AND p.parent_id BETWEEN down.id AND down.id
      UNION ALL
      SELECT s.id FROM public.records s
      WHERE s.organization_id = org AND s.represents_id BETWEEN down.id AND down.id) c
    WHERE down.depth < 1000
  )
  SELECT coalesce(array_agg(DISTINCT r.id), '{}')
  INTO hidden
  FROM down
  JOIN public.records r ON r.organization_id = org AND r.id = down.id
  WHERE public.record_protocol_hides(r);
  IF cardinality(hidden) = 0 THEN
    RETURN 0;
  END IF;
  DELETE FROM public.public_search_documents d
  WHERE d.organization_id = org AND d.record_id = ANY (hidden);
  GET DIAGNOSTICS n = ROW_COUNT;
  moved := moved + n;
  -- Only when a row is to change: an UPDATE matching nothing still takes
  -- the table's lock, which OAI-PMH's lists wait on until this commits.
  IF NOT EXISTS (SELECT 1 FROM public.oai_datestamps h
                 WHERE h.organization_id = org AND h.record_id = ANY (hidden)
                   AND NOT h.deleted) THEN
    RETURN moved;
  END IF;
  -- Never earlier than the site's latest datestamp (as the pass's own
  -- writes), so harvesters asking "from" their last visit see the deletion.
  WITH stamps AS (
    SELECT d.site_id,
           greatest(date_trunc('milliseconds', clock_timestamp()),
                    max(d.stamp) + interval '1 millisecond') AS at
    FROM public.oai_datestamps d
    WHERE d.organization_id = org
      AND d.site_id IN (SELECT h.site_id FROM public.oai_datestamps h
                        WHERE h.organization_id = org AND h.record_id = ANY (hidden)
                          AND NOT h.deleted)
    GROUP BY d.site_id
  )
  UPDATE public.oai_datestamps d
  SET deleted = true, stamp = s.at
  FROM stamps s
  WHERE d.organization_id = org AND d.site_id = s.site_id
    AND d.record_id = ANY (hidden) AND NOT d.deleted;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN moved + n;
END
$$;

CREATE OR REPLACE FUNCTION public.deaccessions_parts_withdrawn() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(393, hashtext(NEW.organization_id::text));
  IF EXISTS (
       WITH RECURSIVE named AS (
         SELECT (x.value #>> '{}')::uuid AS id
         FROM jsonb_array_elements(NEW.definition -> 'recordIds') AS x(value)
       ), below(id, state, depth) AS (
         SELECT r.id, r.workflow_state, 1 FROM public.records r
         WHERE r.organization_id = NEW.organization_id
           AND (r.parent_id IN (SELECT id FROM named) OR r.represents_id IN (SELECT id FROM named))
         UNION ALL
         SELECT r.id, r.workflow_state, b.depth + 1 FROM below b
         CROSS JOIN LATERAL (
           SELECT p.id, p.workflow_state FROM public.records p
           WHERE p.organization_id = NEW.organization_id AND p.parent_id BETWEEN b.id AND b.id
           UNION ALL
           SELECT s.id, s.workflow_state FROM public.records s
           WHERE s.organization_id = NEW.organization_id
             AND s.represents_id BETWEEN b.id AND b.id) r
         WHERE b.depth < 70
       )
       SELECT 1 FROM below
       WHERE state IN ('published', 'ready_for_review')
         AND id NOT IN (SELECT id FROM named)) THEN
    RAISE EXCEPTION 'withdraw or move the published parts and scans of its records before completing a deaccession'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'deaccessions_parts_withdrawn';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.records_not_under_deaccessioned() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  moved boolean := TG_OP = 'INSERT'
    OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
    OR NEW.represents_id IS DISTINCT FROM OLD.represents_id;
BEGIN
  IF NEW.parent_id IS NULL AND NEW.represents_id IS NULL THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock_shared(393, hashtext(NEW.organization_id::text));
  IF NOT EXISTS (SELECT 1 FROM public.deaccession_records d
                 WHERE d.organization_id = NEW.organization_id AND d.completed) THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
       WITH RECURSIVE above(id, depth) AS (
         SELECT x.id, 1 FROM (VALUES (NEW.parent_id), (NEW.represents_id)) AS x(id)
         WHERE x.id IS NOT NULL
         UNION ALL
         SELECT u.id, a.depth + 1 FROM above a
         CROSS JOIN LATERAL (SELECT r.parent_id, r.represents_id FROM public.records r
                             WHERE r.organization_id = NEW.organization_id AND r.id = a.id
                             LIMIT 1) AS r
         CROSS JOIN LATERAL (VALUES (r.parent_id), (r.represents_id)) AS u(id)
         WHERE u.id IS NOT NULL AND a.depth < 70
       )
       SELECT 1 FROM public.deaccession_records d
       WHERE d.organization_id = NEW.organization_id
         AND d.record_id IN (SELECT id FROM above)
         AND d.completed) THEN
    RETURN NEW;
  END IF;
  IF NEW.workflow_state = 'published'
     OR (moved AND EXISTS (
       WITH RECURSIVE below(id, state, depth) AS (
         SELECT r.id, r.workflow_state, 1 FROM public.records r
         WHERE r.organization_id = NEW.organization_id
           AND (r.parent_id = NEW.id OR r.represents_id = NEW.id)
         UNION ALL
         SELECT r.id, r.workflow_state, b.depth + 1 FROM below b
         CROSS JOIN LATERAL (
           SELECT p.id, p.workflow_state FROM public.records p
           WHERE p.organization_id = NEW.organization_id AND p.parent_id BETWEEN b.id AND b.id
           UNION ALL
           SELECT s.id, s.workflow_state FROM public.records s
           WHERE s.organization_id = NEW.organization_id
             AND s.represents_id BETWEEN b.id AND b.id) r
         WHERE b.depth < 70
       )
       SELECT 1 FROM below WHERE state IN ('published', 'ready_for_review'))) THEN
    RAISE EXCEPTION 'nothing is published under a deaccessioned record'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'records_under_deaccessioned';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.public_record_points(p_org uuid, p_site uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH places AS MATERIALIZED (
    -- Every place public on the site, asked of each once.
    SELECT pl.id, pl.latitude, pl.longitude, pl.fields,
           coalesce(pl.fields ->> 'location_certainty', '') AS certainty
    FROM public.records pl
    WHERE pl.organization_id = p_org AND pl.kind = 'place'
      AND public.record_public_on_site(pl, p_site)
  ),
  larger AS MATERIALIZED (
    SELECT DISTINCT j.rid #>> '{}' AS id
    FROM places c
    CROSS JOIN LATERAL jsonb_path_query(c.fields,
           'strict $.** ? (@.recordId.type() == "string").recordId') AS j(rid)
    WHERE j.rid #>> '{}' <> c.id::text
  ),
  standing AS MATERIALIZED (
    -- The places that may stand in for a record with no position of its own.
    SELECT pl.id, pl.latitude, pl.longitude, pl.certainty = 'exact' AS exact
    FROM places pl
    WHERE pl.latitude IS NOT NULL
      AND pl.longitude IS NOT NULL
      AND pl.certainty <> 'area'
      AND pl.id::text NOT IN (SELECT l.id FROM larger l)
  ),
  linked AS MATERIALIZED (
    -- The place that stands in for each record, before asking whether the
    -- record is public.
    SELECT DISTINCT ON (r.id) r.id, r.kind, f.latitude, f.longitude, f.id AS place_id, f.exact
    FROM public.records r
    CROSS JOIN LATERAL jsonb_path_query(r.fields,
           'strict $.** ? (@.recordId.type() == "string").recordId')
         WITH ORDINALITY AS j(rid, n)
    JOIN standing f ON f.id::text = j.rid #>> '{}'
    WHERE r.organization_id = p_org
      AND r.kind <> 'place'
      AND r.workflow_state = 'published'
      AND EXISTS (SELECT 1 FROM standing)
      AND NOT EXISTS (
        SELECT 1 FROM public.record_positions x
        WHERE x.organization_id = r.organization_id AND x.record_id = r.id)
    ORDER BY r.id, f.exact DESC, j.n
  )
  SELECT coalesce(jsonb_agg(
           jsonb_build_object('id', p.id, 'kind', p.kind, 'lat', p.lat,
                              'lng', p.lng, 'precision', p.precision)
           || CASE WHEN p.place_id IS NULL THEN '{}'::jsonb
                   ELSE jsonb_build_object('placeId', p.place_id) END
           || CASE WHEN p.approximate THEN '{"approximate": true}'::jsonb ELSE '{}'::jsonb END
           ORDER BY p.id), '[]'::jsonb)
  FROM (
    SELECT u.id, u.kind, u.precision, u.lat, u.lng, u.place_id, u.approximate
    FROM (
      SELECT x.record_id::text AS id, r.kind, x.precision,
             CASE WHEN x.precision = 'blurred'
                  THEN round(((floor(x.latitude / 0.01) + 0.5) * 0.01)::numeric, 6)::float8
                  ELSE x.latitude END AS lat,
             CASE WHEN x.precision = 'blurred'
                  THEN round(((floor(x.longitude / 0.01) + 0.5) * 0.01)::numeric, 6)::float8
                  ELSE x.longitude END AS lng,
             NULL::text AS place_id,
             false AS approximate,
             x.record_id
      FROM public.record_positions x
      JOIN public.records r ON r.organization_id = x.organization_id AND r.id = x.record_id
      WHERE x.organization_id = p_org
        AND x.precision <> 'hidden'
      UNION ALL
      SELECT l.id::text, l.kind, 'exact', l.latitude, l.longitude, l.place_id::text,
             NOT l.exact, l.id
      FROM linked l
    ) u
    -- Asked in order until the map is full. A sub-select on purpose: as a
    -- join or a plain condition the planner may ask it of every record first.
    WHERE (SELECT public.record_public_on_site(r, p_site) FROM public.records r
           WHERE r.organization_id = p_org AND r.id = u.record_id)
    ORDER BY u.id
    LIMIT 5000) p
$$;

CREATE OR REPLACE FUNCTION public.visitor_sees_protocol(p_org uuid, p_protocol uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1
    FROM public.visitor_sessions s
    JOIN public.visitor_sign_in_sites o
      ON o.organization_id = s.organization_id AND o.site_id = s.site_id AND o.enabled
    JOIN public.cultural_protocols c
      ON c.organization_id = s.organization_id AND c.site_id = s.site_id
    JOIN public.visitor_group_members m
      ON m.organization_id = s.organization_id AND m.visitor_id = s.visitor_id
     AND m.site_id = c.site_id
    WHERE s.token_hash = current_setting('oculus.visitor_session', true)
      AND s.expires_at > clock_timestamp()
      AND s.organization_id = p_org AND c.id = p_protocol
      AND (c.access = 'group'
           OR (c.access = 'strict'
               AND EXISTS (SELECT 1 FROM public.cultural_protocol_groups g
                           WHERE g.organization_id = c.organization_id
                             AND g.protocol_id = c.id AND g.group_id = m.group_id))));
END
$$;
