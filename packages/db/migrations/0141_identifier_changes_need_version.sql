-- The database refuses an identifier change without a version (S-092, D-063
-- amended). Numbered 0141, reserved in docs/SPRINT.md.
--
-- Since 0123 (S-061) a change to a record's numbers is a version of the
-- record: the service saves the numbers and then writes the next version,
-- whose `identifiers` snapshot the database fills in. But only the service
-- kept that rule. A write to record_identifiers or former_identifiers with
-- no version (direct SQL as the writer role, or a later code path that
-- forgets) could commit: History wouldn't show it, a stale save wouldn't
-- conflict with it, and the next save's changed_fields would credit the
-- change to whoever saved next.
--
-- Now, at commit, for every row of a record's current or former numbers
-- touched in the transaction, the record's latest version must hold that
-- type's numbers as they now stand (the same shape as
-- record_identifier_snapshot's, 0123). So a change needs its version, written
-- after the numbers in the same transaction, as the service does; rewriting
-- the same numbers needs none. A record that is gone by commit (deleted with
-- its deletion version; its numbers go with it) is not checked. Like
-- zzzz_records_have_version (0005), the check is a deferred constraint
-- trigger, so the order of statements inside the transaction is free, and
-- SET CONSTRAINTS … IMMEDIATE only runs it sooner.
--
-- The check is per row and per type, not the whole snapshot each time: a
-- record may hold hundreds of former numbers of hundreds of types, and
-- comparing everything once per row would take minutes. Each row compares
-- only its own type's numbers; every type that changed has a row that
-- changed, so nothing is missed.

-- One type's numbers on a record, as record_identifier_snapshot (0123) holds
-- them under that type's key; NULL when the record has none of that type.
CREATE FUNCTION public.record_identifier_type_snapshot(org uuid, rec uuid, type text)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM public.record_identifiers i
                           WHERE i.organization_id = org AND i.record_id = rec
                             AND i.type_key = type)
                OR EXISTS (SELECT 1 FROM public.former_identifiers f
                           WHERE f.organization_id = org AND f.record_id = rec
                             AND f.type_key = type)
  THEN jsonb_build_object(
         'current', coalesce((
           SELECT jsonb_agg(jsonb_build_object('value', i.value, 'primary', i.is_primary)
                            ORDER BY i.position)
           FROM public.record_identifiers i
           WHERE i.organization_id = org AND i.record_id = rec AND i.type_key = type),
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

CREATE FUNCTION public.record_identifiers_require_version() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  touched record;
  stored jsonb;
BEGIN
  -- The row's record and type before and after (an UPDATE can't move a row
  -- to another record, 0003's identity trigger, but both are looked at all
  -- the same).
  FOR touched IN
    SELECT DISTINCT t.org, t.rec, t.type
    FROM (SELECT OLD.organization_id AS org, OLD.record_id AS rec, OLD.type_key AS type
          WHERE TG_OP <> 'INSERT'
          UNION ALL
          SELECT NEW.organization_id, NEW.record_id, NEW.type_key
          WHERE TG_OP <> 'DELETE') AS t
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.records
                   WHERE organization_id = touched.org AND id = touched.rec) THEN
      CONTINUE;
    END IF;
    SELECT v.identifiers INTO stored FROM public.record_versions v
    WHERE v.organization_id = touched.org AND v.record_id = touched.rec
    ORDER BY v.version DESC LIMIT 1;
    IF NOT FOUND OR stored IS NULL
       OR (stored -> touched.type) IS DISTINCT FROM
          public.record_identifier_type_snapshot(touched.org, touched.rec, touched.type) THEN
      RAISE EXCEPTION 'A record''s numbers were changed without storing its version.'
        USING ERRCODE = 'integrity_constraint_violation',
              CONSTRAINT = 'record_identifiers_have_version';
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER zzzz_record_identifiers_have_version
  AFTER INSERT OR UPDATE OR DELETE ON public.record_identifiers
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.record_identifiers_require_version();

CREATE CONSTRAINT TRIGGER zzzz_former_identifiers_have_version
  AFTER INSERT OR UPDATE OR DELETE ON public.former_identifiers
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.record_identifiers_require_version();

-- Fire always, like the other guards (0126): a session with
-- session_replication_role = replica doesn't get past them.
ALTER TABLE public.record_identifiers
  ENABLE ALWAYS TRIGGER zzzz_record_identifiers_have_version;
ALTER TABLE public.former_identifiers
  ENABLE ALWAYS TRIGGER zzzz_former_identifiers_have_version;
