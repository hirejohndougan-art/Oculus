-- Cultural protocols on every public listing (T-172b, D-506).
--
-- 0553 made record_public_on_site refuse a record a protocol hides, so every
-- public read of a record says "page not found". The public lists that are
-- built by the background pass (the search index with its counts and
-- facets, OAI-PMH's stored datestamps with the browse, people and places
-- counts, the sitemap) only learn of it at that site's next pass. This
-- takes a record out of the search index and marks it deleted for OAI-PMH
-- (a new datestamp, so harvesters drop it) at once, in the same transaction
-- as the change that hides it:
--
--   * a record put under a protocol, or moved to another one;
--   * a protocol made to hide more (closed, or a time of year set or
--     changed): every record under it;
--   * a record moved (another parent, or a scan of another record): it and
--     everything below it and every scan of any of those, when the
--     organization has a protocol that can hide.
--
-- What it drops is what record_protocol_hides says is hidden now; the pass
-- puts back anything public again. A season starting or ending is caught
-- by the pass (publicOutputMarker changes with the organization's day while
-- a protocol has a time of year).

CREATE FUNCTION public.drop_protocol_hidden_from_public(org uuid, roots uuid[])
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
    JOIN public.records c
      ON c.organization_id = org AND (c.parent_id = down.id OR c.represents_id = down.id)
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

CREATE FUNCTION public.record_protocols_drop_hidden() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM public.drop_protocol_hidden_from_public(NEW.organization_id, ARRAY[NEW.record_id]);
  RETURN NULL;
END
$$;

CREATE TRIGGER record_protocols_drop_hidden
  AFTER INSERT OR UPDATE OF protocol_id ON public.record_protocols
  FOR EACH ROW EXECUTE FUNCTION public.record_protocols_drop_hidden();

CREATE FUNCTION public.cultural_protocols_drop_hidden() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM public.drop_protocol_hidden_from_public(
    NEW.organization_id,
    ARRAY(SELECT x.record_id FROM public.record_protocols x
          WHERE x.organization_id = NEW.organization_id AND x.protocol_id = NEW.id));
  RETURN NULL;
END
$$;

CREATE TRIGGER cultural_protocols_drop_hidden
  AFTER UPDATE OF access, season_from, season_to ON public.cultural_protocols
  FOR EACH ROW
  WHEN (OLD.access IS DISTINCT FROM NEW.access
        OR OLD.season_from IS DISTINCT FROM NEW.season_from
        OR OLD.season_to IS DISTINCT FROM NEW.season_to)
  EXECUTE FUNCTION public.cultural_protocols_drop_hidden();

CREATE FUNCTION public.records_drop_protocol_hidden() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  -- A move hides only through a protocol above its new place: when none
  -- there can hide, nothing is walked (bulk moves stay cheap).
  IF NOT EXISTS (
    WITH RECURSIVE up(id, depth) AS (
      SELECT v, 0 FROM (VALUES (NEW.parent_id), (NEW.represents_id)) AS t(v)
      WHERE v IS NOT NULL
      UNION
      SELECT p.parent_id, up.depth + 1
      FROM up
      JOIN public.records p ON p.organization_id = NEW.organization_id AND p.id = up.id
      WHERE p.parent_id IS NOT NULL AND up.depth < 1000
    )
    SELECT 1 FROM up
    JOIN public.record_protocols x
      ON x.organization_id = NEW.organization_id AND x.record_id = up.id
    JOIN public.cultural_protocols c
      ON c.organization_id = x.organization_id AND c.id = x.protocol_id
    WHERE c.access <> 'open' OR c.season_from IS NOT NULL
  ) THEN
    RETURN NULL;
  END IF;
  PERFORM public.drop_protocol_hidden_from_public(NEW.organization_id, ARRAY[NEW.id]);
  RETURN NULL;
END
$$;

CREATE TRIGGER records_drop_protocol_hidden
  AFTER UPDATE OF parent_id, represents_id ON public.records
  FOR EACH ROW
  WHEN (OLD.parent_id IS DISTINCT FROM NEW.parent_id
        OR OLD.represents_id IS DISTINCT FROM NEW.represents_id)
  EXECUTE FUNCTION public.records_drop_protocol_hidden();

ALTER TABLE public.record_protocols ENABLE ALWAYS TRIGGER record_protocols_drop_hidden;
ALTER TABLE public.cultural_protocols ENABLE ALWAYS TRIGGER cultural_protocols_drop_hidden;
ALTER TABLE public.records ENABLE ALWAYS TRIGGER records_drop_protocol_hidden;
