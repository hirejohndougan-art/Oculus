-- Checks every new record runs, made to cost the same however many
-- records an organization has (S-122, D-841). Numbered from chat L18's own
-- range in docs/BUILD-LEAN.md (0850 to 0859). Each gives the same answer for
-- the same rows as before; only how it finds them changes.
--
-- PostgreSQL picks how to run them from what it knows of the tables, and
-- while a table is new or growing fast (a large finding aid imported in one
-- transaction) it knows nothing: they then read every row of the
-- organization for each record written. At 25,000 units that was most of the
-- time an import held up everyone else's work.
--
-- records_not_under_deaccessioned (0397): nothing is published under a
-- deaccessioned record.
-- - An organization with no completed deaccession has none above anything
--   (still asked after the advisory lock of class 393, so one completing at
--   the same moment is seen, as before).
-- - Each step up finds its one record by the primary key: a LATERAL with a
--   LIMIT, which can't be turned into a join over them all.
--
-- record_identifier_snapshot (0123) and record_identifier_type_snapshot
-- (0141): the numbers a record holds, all of them and one type's.
-- - The record's numbers are found first, and the type looked at after
--   (MATERIALIZED keeps the two apart), so the index of all the organization's
--   numbers of a type, record_identifiers_type, is never the way in.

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
         SELECT r.id, r.workflow_state, b.depth + 1 FROM below b JOIN public.records r
           ON r.organization_id = NEW.organization_id
          AND (r.parent_id = b.id OR r.represents_id = b.id)
         WHERE b.depth < 70
       )
       SELECT 1 FROM below WHERE state IN ('published', 'ready_for_review'))) THEN
    RAISE EXCEPTION 'nothing is published under a deaccessioned record'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'records_under_deaccessioned';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.record_identifier_type_snapshot(org uuid, rec uuid, type text)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  WITH record_numbers AS MATERIALIZED (
    SELECT i.type_key, i.value, i.is_primary, i.position
    FROM public.record_identifiers i
    WHERE i.organization_id = org AND i.record_id = rec
  ), current_numbers AS (
    SELECT n.value, n.is_primary, n.position FROM record_numbers n WHERE n.type_key = type
  )
  SELECT CASE WHEN EXISTS (SELECT 1 FROM current_numbers)
                OR EXISTS (SELECT 1 FROM public.former_identifiers f
                           WHERE f.organization_id = org AND f.record_id = rec
                             AND f.type_key = type)
  THEN jsonb_build_object(
         'current', coalesce((
           SELECT jsonb_agg(jsonb_build_object('value', c.value, 'primary', c.is_primary)
                            ORDER BY c.position)
           FROM current_numbers c),
           '[]'::jsonb),
         'former', coalesce((
           SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                    'value', f.value,
                    'retiredAt', to_char(f.retired_at AT TIME ZONE 'UTC',
                                         'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                    'note', f.note)) ORDER BY f.position)
           FROM public.former_identifiers f
           WHERE f.organization_id = org AND f.record_id = rec AND f.type_key = type),
           '[]'::jsonb))
  END
$$;

CREATE OR REPLACE FUNCTION public.record_identifier_snapshot(org uuid, rec uuid) RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  WITH current_numbers AS MATERIALIZED (
    SELECT i.type_key, i.value, i.is_primary, i.position
    FROM public.record_identifiers i
    WHERE i.organization_id = org AND i.record_id = rec
  ), former_numbers AS MATERIALIZED (
    SELECT f.type_key, f.value, f.retired_at, f.note, f.position
    FROM public.former_identifiers f
    WHERE f.organization_id = org AND f.record_id = rec
  )
  SELECT coalesce(jsonb_object_agg(t.type_key, jsonb_build_object(
           'current', coalesce((
             SELECT jsonb_agg(jsonb_build_object('value', i.value, 'primary', i.is_primary)
                              ORDER BY i.position)
             FROM current_numbers i WHERE i.type_key = t.type_key),
             '[]'::jsonb),
           'former', coalesce((
             SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                      'value', f.value,
                      'retiredAt', to_char(f.retired_at AT TIME ZONE 'UTC',
                                           'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                      'note', f.note)) ORDER BY f.position)
             FROM former_numbers f WHERE f.type_key = t.type_key),
             '[]'::jsonb))), '{}'::jsonb)
  FROM (SELECT type_key FROM current_numbers
        UNION
        SELECT type_key FROM former_numbers) AS t
$$;
